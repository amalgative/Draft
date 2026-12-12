# The .rpm's %postun (bundle.linux.rpm.postRemoveScript).
#
# Tauri's rpm builder adds files but not the directories they live in, so
# nothing owns /usr/share/licenses/amalgative-draft/ and a removal would leave
# it behind, empty: the .rpm did exactly that with its doc directory
# (clean-install test, 2026-10-19). $1 is how many versions remain installed:
# 0 is a removal; 1 or more is an upgrade, and the new version's files are
# already in the directory, so it is left alone.
if [ "$1" -eq 0 ]; then
  rmdir /usr/share/licenses/amalgative-draft 2>/dev/null || :
fi
