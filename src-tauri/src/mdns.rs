//! Pure-Rust LAN mDNS discovery for Amalgative Server (`_amalgative._tcp.local`).
//!
//! Uses only `std::net` (zero external crates, so `NOTICE` and bundled licences
//! stay untouched). Sends a single RFC 6762 PTR multicast query to
//! `224.0.0.251:5353`, gathers responses within the bounded timeout, decodes
//! PTR/SRV/TXT/A records with loop-safe RFC 1035 compression-pointer handling,
//! and returns deduplicated server entries for one-click LAN onboarding.

use std::collections::{BTreeMap, HashMap, HashSet};
use std::net::{Ipv4Addr, SocketAddrV4, UdpSocket};
use std::time::{Duration, Instant};

use serde::Serialize;

/// mDNS service type advertised by Amalgative Server v0.2.9+ (`AMED_MDNS=1`).
pub const AMALGATIVE_MDNS_SERVICE: &str = "_amalgative._tcp.local";
const MDNS_MULTICAST_ADDR: Ipv4Addr = Ipv4Addr::new(224, 0, 0, 251);
const MDNS_PORT: u16 = 5353;

const TYPE_A: u16 = 1;
const TYPE_PTR: u16 = 12;
const TYPE_TXT: u16 = 16;
const TYPE_SRV: u16 = 33;

/// One Amalgative Server discovered over LAN mDNS.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscoveredLanServer {
    pub name: String,
    pub host: String,
    pub port: u16,
    pub url: String,
    pub version: Option<String>,
    pub path: String,
    pub pki: bool,
}

/// Build an RFC 6762 standard DNS PTR query packet for `service` (unicast-response).
pub fn build_ptr_query(service: &str) -> Vec<u8> {
    let mut buf = Vec::with_capacity(64);
    // Header: ID=0, Flags=0, QDCOUNT=1, ANCOUNT=0, NSCOUNT=0, ARCOUNT=0
    buf.extend_from_slice(&[0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0, 0]);
    for label in service.trim_end_matches('.').split('.') {
        if label.is_empty() || label.len() > 63 {
            continue;
        }
        buf.push(label.len() as u8);
        buf.extend_from_slice(label.as_bytes());
    }
    buf.push(0); // root label
    buf.extend_from_slice(&TYPE_PTR.to_be_bytes());
    // QCLASS: IN (0x0001) | QU unicast-response bit (0x8000)
    buf.extend_from_slice(&0x8001u16.to_be_bytes());
    buf
}

fn read_u16(packet: &[u8], offset: usize) -> Option<u16> {
    let bytes = packet.get(offset..offset + 2)?;
    Some(u16::from_be_bytes([bytes[0], bytes[1]]))
}

/// Decode an RFC 1035 domain name starting at `offset`, returning `(name, next_offset)`.
/// Safely handles compression pointers (`0xC0`) and rejects pointer loops / truncation.
fn read_name(packet: &[u8], start: usize) -> Option<(String, usize)> {
    let mut labels = Vec::new();
    let mut offset = start;
    let mut next_offset = None;
    let mut jumps = 0usize;

    loop {
        if jumps > 16 {
            return None;
        }
        let len = *packet.get(offset)?;
        if len == 0 {
            if next_offset.is_none() {
                next_offset = Some(offset + 1);
            }
            break;
        }
        if (len & 0xC0) == 0xC0 {
            let low = *packet.get(offset + 1)?;
            let ptr = (((len & 0x3F) as usize) << 8) | (low as usize);
            if ptr >= packet.len() {
                return None;
            }
            if next_offset.is_none() {
                next_offset = Some(offset + 2);
            }
            offset = ptr;
            jumps += 1;
            continue;
        }
        if (len & 0xC0) != 0 {
            return None;
        }
        let seg_len = len as usize;
        let end = offset.checked_add(1)?.checked_add(seg_len)?;
        let seg = packet.get(offset + 1..end)?;
        labels.push(String::from_utf8_lossy(seg).into_owned());
        offset = end;
    }

    Some((labels.join("."), next_offset?))
}

fn parse_txt_rdata(rdata: &[u8]) -> (Option<String>, Option<String>, bool) {
    let mut version = None;
    let mut path = None;
    let mut pki = false;
    let mut i = 0usize;
    while i < rdata.len() {
        let len = rdata[i] as usize;
        i += 1;
        if len == 0 || i + len > rdata.len() {
            break;
        }
        let entry = String::from_utf8_lossy(&rdata[i..i + len]);
        i += len;
        if let Some((k, v)) = entry.split_once('=') {
            match k.trim().to_ascii_lowercase().as_str() {
                "v" | "version" => {
                    let trimmed = v.trim();
                    if !trimmed.is_empty() {
                        version = Some(trimmed.to_string());
                    }
                }
                "path" => {
                    let trimmed = v.trim();
                    if !trimmed.is_empty() {
                        path = Some(trimmed.to_string());
                    }
                }
                "pki" => {
                    let trimmed = v.trim().to_ascii_lowercase();
                    pki = trimmed == "1" || trimmed == "true" || trimmed == "yes";
                }
                _ => {}
            }
        }
    }
    (version, path, pki)
}

fn normalize_path(raw: Option<String>) -> String {
    match raw {
        None => "/".to_string(),
        Some(p) => {
            let trimmed = p.trim();
            if trimmed.is_empty() || trimmed == "/" {
                "/".to_string()
            } else if trimmed.starts_with('/') {
                trimmed.trim_end_matches('/').to_string()
            } else {
                format!("/{}", trimmed.trim_end_matches('/'))
            }
        }
    }
}

fn instance_display_name(instance_fqdn: &str) -> String {
    let suffix = format!(".{}", AMALGATIVE_MDNS_SERVICE);
    let lower = instance_fqdn.to_ascii_lowercase();
    if let Some(pos) = lower.strip_suffix(&suffix) {
        return instance_fqdn[..pos.len()].to_string();
    }
    instance_fqdn
        .split('.')
        .next()
        .unwrap_or(instance_fqdn)
        .to_string()
}

/// Parse an mDNS response packet and assemble any `_amalgative._tcp.local` servers.
/// Never panics on malformed or truncated input.
pub fn parse_mdns_response(packet: &[u8]) -> Vec<DiscoveredLanServer> {
    if packet.len() < 12 {
        return Vec::new();
    }
    let qdcount = read_u16(packet, 4).unwrap_or(0) as usize;
    let ancount = read_u16(packet, 6).unwrap_or(0) as usize;
    let nscount = read_u16(packet, 8).unwrap_or(0) as usize;
    let arcount = read_u16(packet, 10).unwrap_or(0) as usize;

    let mut offset = 12usize;
    for _ in 0..qdcount {
        let Some((_, next)) = read_name(packet, offset) else {
            return Vec::new();
        };
        if next + 4 > packet.len() {
            return Vec::new();
        }
        offset = next + 4;
    }

    let target_service_lower = AMALGATIVE_MDNS_SERVICE.to_ascii_lowercase();
    let mut ptr_instances: Vec<String> = Vec::new();
    let mut srv_by_name: HashMap<String, (u16, String)> = HashMap::new();
    let mut txt_by_name: HashMap<String, (Option<String>, Option<String>, bool)> = HashMap::new();
    let mut a_by_host: HashMap<String, String> = HashMap::new();

    let total_rr = ancount.saturating_add(nscount).saturating_add(arcount);
    for _ in 0..total_rr {
        let Some((name, after_name)) = read_name(packet, offset) else {
            break;
        };
        let Some(rr_type) = read_u16(packet, after_name) else {
            break;
        };
        let Some(rdlength) = read_u16(packet, after_name + 8) else {
            break;
        };
        let rdata_start = after_name + 10;
        let Some(rdata_end) = rdata_start.checked_add(rdlength as usize) else {
            break;
        };
        if rdata_end > packet.len() {
            break;
        }
        let rdata = &packet[rdata_start..rdata_end];
        let name_lower = name.to_ascii_lowercase();

        match rr_type {
            TYPE_PTR if name_lower == target_service_lower => {
                if let Some((instance, _)) = read_name(packet, rdata_start) {
                    ptr_instances.push(instance);
                }
            }
            TYPE_SRV if rdlength >= 6 => {
                let port = u16::from_be_bytes([rdata[4], rdata[5]]);
                if let Some((target_host, _)) = read_name(packet, rdata_start + 6) {
                    srv_by_name.insert(name_lower, (port, target_host));
                }
            }
            TYPE_TXT => {
                txt_by_name.insert(name_lower, parse_txt_rdata(rdata));
            }
            TYPE_A if rdlength == 4 => {
                let ip = Ipv4Addr::new(rdata[0], rdata[1], rdata[2], rdata[3]).to_string();
                a_by_host.insert(name_lower, ip);
            }
            _ => {}
        }
        offset = rdata_end;
    }

    // If a responder omitted the PTR record but included SRV under our service, include it too.
    if ptr_instances.is_empty() {
        let suffix = format!(".{}", target_service_lower);
        for k in srv_by_name.keys() {
            if k.ends_with(&suffix) {
                ptr_instances.push(k.clone());
            }
        }
    }

    let mut by_url: BTreeMap<String, DiscoveredLanServer> = BTreeMap::new();
    for instance in ptr_instances {
        let inst_lower = instance.to_ascii_lowercase();
        let Some((port, target_host)) = srv_by_name.get(&inst_lower) else {
            continue;
        };
        if *port == 0 {
            continue;
        }
        let host_lower = target_host.to_ascii_lowercase();
        let host = a_by_host
            .get(&host_lower)
            .cloned()
            .unwrap_or_else(|| target_host.clone());
        let (version, raw_path, pki) = txt_by_name
            .get(&inst_lower)
            .cloned()
            .unwrap_or((None, None, false));
        let path = normalize_path(raw_path);
        let url_path = if path == "/" { "" } else { path.as_str() };
        let url = format!("http://{}:{}{}", host, port, url_path);
        by_url.entry(url.clone()).or_insert_with(|| DiscoveredLanServer {
            name: instance_display_name(&instance),
            host,
            port: *port,
            url,
            version,
            path,
            pki,
        });
    }

    by_url.into_values().collect()
}

/// Probe the local network for Amalgative Server instances via mDNS multicast.
/// Returns an empty list gracefully when multicast/LAN access is unavailable.
#[tauri::command]
pub fn discover_lan_servers(timeout_ms: Option<u64>) -> Result<Vec<DiscoveredLanServer>, String> {
    let wait_ms = timeout_ms.unwrap_or(1200).clamp(200, 4000);
    let Ok(socket) = UdpSocket::bind("0.0.0.0:0") else {
        return Ok(Vec::new());
    };
    let _ = socket.set_multicast_loop_v4(true);
    let _ = socket.set_multicast_ttl_v4(1);

    let dest = SocketAddrV4::new(MDNS_MULTICAST_ADDR, MDNS_PORT);
    let query = build_ptr_query(AMALGATIVE_MDNS_SERVICE);
    if socket.send_to(&query, dest).is_err() {
        return Ok(Vec::new());
    }

    let deadline = Instant::now() + Duration::from_millis(wait_ms);
    let mut buf = [0u8; 4096];
    let mut seen_urls = HashSet::new();
    let mut results = Vec::new();

    loop {
        let now = Instant::now();
        if now >= deadline {
            break;
        }
        let remaining = deadline - now;
        let _ = socket.set_read_timeout(Some(remaining.min(Duration::from_millis(250))));
        match socket.recv_from(&mut buf) {
            Ok((len, _addr)) => {
                for server in parse_mdns_response(&buf[..len]) {
                    if seen_urls.insert(server.url.clone()) {
                        results.push(server);
                    }
                }
            }
            Err(err)
                if err.kind() == std::io::ErrorKind::WouldBlock
                    || err.kind() == std::io::ErrorKind::TimedOut =>
            {
                if Instant::now() >= deadline {
                    break;
                }
            }
            Err(_) => break,
        }
    }

    results.sort_by(|a, b| a.url.cmp(&b.url));
    Ok(results)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn push_name(buf: &mut Vec<u8>, name: &str) {
        for label in name.trim_end_matches('.').split('.') {
            buf.push(label.len() as u8);
            buf.extend_from_slice(label.as_bytes());
        }
        buf.push(0);
    }

    fn push_rr_header(buf: &mut Vec<u8>, name: &str, rr_type: u16, rdata_len: u16) {
        push_name(buf, name);
        buf.extend_from_slice(&rr_type.to_be_bytes());
        buf.extend_from_slice(&1u16.to_be_bytes()); // IN
        buf.extend_from_slice(&120u32.to_be_bytes()); // TTL
        buf.extend_from_slice(&rdata_len.to_be_bytes());
    }

    #[test]
    fn builds_valid_ptr_query_for_amalgative_service() {
        let pkt = build_ptr_query(AMALGATIVE_MDNS_SERVICE);
        assert_eq!(&pkt[4..6], &1u16.to_be_bytes()); // QDCOUNT = 1
        let (decoded, after) = read_name(&pkt, 12).expect("decoded qname");
        assert_eq!(decoded, AMALGATIVE_MDNS_SERVICE);
        assert_eq!(read_u16(&pkt, after), Some(TYPE_PTR));
        assert_eq!(read_u16(&pkt, after + 2), Some(0x8001));
    }

    #[test]
    fn parses_ptr_srv_txt_and_a_with_compression_pointers() {
        let mut pkt = Vec::new();
        // Header: ANCOUNT=1, ARCOUNT=3
        pkt.extend_from_slice(&[0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 3]);

        // Answer 1: PTR _amalgative._tcp.local -> Office._amalgative._tcp.local (using compression!)
        let service_offset = pkt.len() as u16;
        push_name(&mut pkt, AMALGATIVE_MDNS_SERVICE);
        pkt.extend_from_slice(&TYPE_PTR.to_be_bytes());
        pkt.extend_from_slice(&1u16.to_be_bytes());
        pkt.extend_from_slice(&120u32.to_be_bytes());
        let ptr_len_pos = pkt.len();
        pkt.extend_from_slice(&0u16.to_be_bytes());
        let instance_offset = pkt.len() as u16;
        pkt.push(6);
        pkt.extend_from_slice(b"Office");
        pkt.push(0xC0 | ((service_offset >> 8) as u8));
        pkt.push((service_offset & 0xFF) as u8);
        let ptr_rdata_len = (pkt.len() - ptr_len_pos - 2) as u16;
        pkt[ptr_len_pos..ptr_len_pos + 2].copy_from_slice(&ptr_rdata_len.to_be_bytes());

        // Additional 1: SRV for compressed instance -> port 8080, target studio.local
        pkt.push(0xC0 | ((instance_offset >> 8) as u8));
        pkt.push((instance_offset & 0xFF) as u8);
        pkt.extend_from_slice(&TYPE_SRV.to_be_bytes());
        pkt.extend_from_slice(&1u16.to_be_bytes());
        pkt.extend_from_slice(&120u32.to_be_bytes());
        let srv_len_pos = pkt.len();
        pkt.extend_from_slice(&0u16.to_be_bytes());
        pkt.extend_from_slice(&[0, 0, 0, 0]); // prio, weight
        pkt.extend_from_slice(&8080u16.to_be_bytes());
        push_name(&mut pkt, "studio.local");
        let srv_rdata_len = (pkt.len() - srv_len_pos - 2) as u16;
        pkt[srv_len_pos..srv_len_pos + 2].copy_from_slice(&srv_rdata_len.to_be_bytes());

        // Additional 2: TXT v=0.2.12, path=/sync, pki=1
        let mut txt = Vec::new();
        for item in ["v=0.2.12", "path=/sync", "pki=1"] {
            txt.push(item.len() as u8);
            txt.extend_from_slice(item.as_bytes());
        }
        push_rr_header(&mut pkt, "Office._amalgative._tcp.local", TYPE_TXT, txt.len() as u16);
        pkt.extend_from_slice(&txt);

        // Additional 3: A studio.local -> 192.168.1.42
        push_rr_header(&mut pkt, "studio.local", TYPE_A, 4);
        pkt.extend_from_slice(&[192, 168, 1, 42]);

        let got = parse_mdns_response(&pkt);
        assert_eq!(got.len(), 1);
        assert_eq!(
            got[0],
            DiscoveredLanServer {
                name: "Office".to_string(),
                host: "192.168.1.42".to_string(),
                port: 8080,
                url: "http://192.168.1.42:8080/sync".to_string(),
                version: Some("0.2.12".to_string()),
                path: "/sync".to_string(),
                pki: true,
            }
        );
    }

    #[test]
    fn malformed_and_looping_packets_return_empty_without_panicking() {
        assert!(parse_mdns_response(&[]).is_empty());
        assert!(parse_mdns_response(&[0; 11]).is_empty());
        // Compression pointer pointing to itself
        let loop_pkt = [0, 0, 0x84, 0, 0, 0, 0, 1, 0, 0, 0, 0, 0xC0, 0x0C];
        assert!(parse_mdns_response(&loop_pkt).is_empty());
    }
}
