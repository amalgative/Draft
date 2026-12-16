import type { Command, History } from "../commands/history";
import type { Drawing } from "../scene/drawing";
import type { Entity, EntityId } from "../scene/entity";
import { t } from "../../i18n/t";

// Compact core English + CAD/AEC/engineering dictionary (~900 stems, expanded
// with regular suffix matching).
const DICT_RAW = `
a about above across act action actual actually add added addition additional
address adjust adjusted adjacent admin after again against age agree ahead aim
air aisle alarm align aligned all allow allowed almost alone along already also
alternating although always am among amount an anchor anchored and angle angled
annex annual anodized another answer any anything apart apparatus appear apply
approved approximate approximately apron arc arch architectural area arm around
arrange arrangement arrow as ask assemble assembly assign assigned associate at
attach attached attack attempt attend attic audit auto automatic automatically
aux auxiliary available average avoid aware away axis
back backing baffle balance balanced balcony ball ballast band bar bare barrier
base baseboard basement basic basically basis bath bathroom battery bay be beam
bearing because become been before begin behind being bell below bench bend
bent beside best better between bevel beyond big bill bin bind binder bit
black blade blank blast bleed blind block blocked blocking bloom blow blue
board boat body bolt bolted bond bonded bonnet booth bore bored boring boss
both bottom bound boundary box brace braced bracing bracket branch brass braze
brazed break breaker brick bridge bright bring broken bronze brown brush bucket
buckle buffer build building built bulb bulk bulkhead bump bumperbundle burn
buried burst bus bushing but butt button buy by bypass
cab cabinet cable cage calc calculate calibration call callout cam came camber
camera can cancel canopy cap capacitor capacity cape capital capture car carbon
card care carpet carriage carrier carry cart case casement casing cast caster
cat catch category caulk caulked caution cavity ceiling cell cement center
centered centerline central ceramic cert certificate chain chair chalk chamber
chamfer chamfered change channel chapter char charge chart chase chassis check
checked checker chemical chest chill chiller chimney chip chisel choice choke
chord chrome chuck chute circle circuit circular clamp clamped clasp class
clean cleaned clear clearance cleared cleat clevis click client clip clipped
clock clockwise close closed closer closest closet closure cloth cloud club
cluster clutch coat coated coating code coil cold collar collect collector
color column comb combination combine combined come comfort command comment
commercial common compact company compare compartmentcompass complete completed
complex component composite compound compress compressed compression compressor
compute computer concave concentrate concentric concrete condense condenser
condition conditioned conduit cone config configuration confirm connect
connected connection connector conserve console constant construct construction
contact container content context continue continuous contour contract contractor
control controlled controller convection convert converter convex cool cooler
cooling coop coordinate coordination copper copy cord core cork corner corona
correct corrected correction corridor corrugated cost cotter count counter
couple coupled coupler coupling course cove cover covered coverplate crack
cradle craft crane crank crate crawlway crease create created credit creek
creep crest crew crib crimp crimped crisp cross crossbeam crossing crown
crude crush crystal cube cubic cue cuffculvert cup cupboard curb cure cured
curling current curtain curve curved cushion custom cut cutoff cutout cutter
cutting cycle cylinder cylindrical
dado daily dam damage damaged damp damper dampproof danger dark dash data
date datum day dead deadbolt deadline deadload deaf deal dealer deck decking
decode decorative decrease dedicated deep default defect defective defense
deflect deflection degree delay delete deleted deliver delivery delta demand
demolish demolition dense density dent depart department depend depth derive
derived describe description design designate designated desk detail detailed
detect detector detent determine develop developed device diagonal diagram
dial diameter diamond diaphragm die diesel differ difference different
differential diffuse diffuser dig digital dike dim dimension dimensional
dimensions dimmer dining dip direct direction directly dirt dirty disable
disabled disc discharge disconnect disconnected discount discover discrete dish
disk dispatch dispense dispenser display disposed distance distant distinct
distort distribution distributor district disturb ditch divide divided divider
do dock document documentation dog dome domestic dominant done door doorjamb
doorknob doorframe doorsill doorway dormer dosage dose dot double doubled
dovetail dowel doweled down downgrade downlight downspout draft drafter drafting
drag drain drainage drained dramatic draw drawer drawing drawn dredge dress
dressed dressing drift drill drilled drip drive driven driver drop dropped
dropper drum dry dryer drywall dual duct ductwork dull dumbwaiter dummy dump
duplex duplicate durable duration during dust dusty duty dwell dwelling dye
dynamic
each eager ear earlier early earth ease easement east eastern easy eaves
eccentric echo edge edged edging edit edited edition editor educate effect
effective effectively efficiency efficient effort egg egress eight eighteen
eighty either eject ejector elastic elbow electric electrical electrician
electrified electrode electronic electronics element elevate elevated elevation
elevator eleven eliminate elite ellipse elliptical else elsewhere embed
embedded embedding emblem emergency emit emitted emphasis employ employee
empty enable enabled enclose enclosed enclosure encode encoder encompass
encounter end ended ending endless endorse energy enforce engage engaged
engine engineer engineering enhance enjoy enough enrich enroll ensure enter
enterprise entire entirely entity entrance entry envelope environment equal
equally equip equipment equipped equivalent erase erased erect erected erection
err error escape especially essential establish established estimate etc etch
etched evaluate even evening event eventually ever every everybody everyone
everything evidence exact exactly examine example exceed except excess
exchange excite exclude excluded execute executive exercise exhaust exist
existing exit expand expanded expansion expect expected expense experience
experiment expert explain explode exploded exploit explore explosion expose
exposed express extend extended extension exterior external extra extract
extracted extractor extreme extrusion eye eyebolt eyelet
fabric fabricate fabricated fabrication face faced facet facility facing fact
factor factory fade fail failed failure faint fair fairly fall false fame
familiar family fan fancy far fare farm fascia fast fasten fastened fastener
fastest fat fatal father fatigue faucet fault favor favorable feature fed
federal feed feedback feeder feel feet fell fellow felt female fence fencing
ferrule fetch fever few fiber fiberglass fiction field fifteen fifth fifty fight
figure filament file filed fill filled filler fillet film filter filtered final
finally finance find fine finest finger finish finished fire firebox
firebreak firedoor fireplace fireproof fireproofing firesafe firewall firm
first fiscal fish fit fitted fitting five fix fixed fixture flag flake flame
flange flanged flap flare flared flash flashing flat flatten flattened flavor
flaw fleet flex flexible flick flight flip float floated floating flood floor
flooring flow flowchart flue fluid flush flute flutter flux fly flywheel foam
focus fog foil fold folded folder foliage follow followed following font food
foot footing footplate footprint for force forced forcefit fore forehead
foreign foresee forest forever forge forged forget fork form formal format
formed former formula forth fortify fortunate fortune forty forward fossil
foul found foundation foundry fountain four fourteen fourth fraction fracture
fragile frame framed framework flange free freeze freezer freight french
frequency frequent fresh friction friend from front frost frosted frozen fruit
fuel fulcrum full fully fume function functional fund fundamental funnel fur
furnace furnish furnished furniture furring furrow further fuse fused fusible
fusion future
gable gain gale gallery gallon gallop galvanize galvanized game gang gantry gap
garage garbage garden gargoyle garment gas gasket gate gauge gauze gear
geared gearbox gearmotor general generally generate generated generator generic
genuine geometry get giant gift gild girder girl give given glad glance gland
glare glass glazed glazing glide glider globe gloom gloss glossy glove glow
glue glued go goal goat gold golden gone good goods goose gore gorge got
govern governed governor grab grade graded gradient gradual gradually grain
granite grant graph graphic graphite grasp grass grate grated grating gravel
gravity gray grease greased greaseproof great greater greatest green grid
grille grillwork grind grinder grip gripper grit groove grooved gross ground
grounded grounding group grouped grout grouted grow growth guard guardrail
guess guest guide guideline guillotine gulf gum gun gusset gutter guy gym
gypsum
habit hack hacksaw hail hair half halfround hall hallway halter hammer hand
handbook handle handled handler handrail handsaw hang hanger hanging happen
hard harden hardened hardness hardware hardwood harm harmful harmony harness
harsh has hatch hatched hatchway haul have hazard head header heading
headlight headroom headset headwall health healthy heap hear heart hearth
heat heated heater heating heavy edge heel height held helical helix hello
helm helmet help helper helpful hem hence her herb here heritage hero hers
herself hesitate hex hexagon hexagonal hi hid hidden hide high higher
highest highlight highly highway hinge hinged hint hip hire his history hit
hitch hive hoard hoist hold holder holding hole hollow home homogeneous hood
hook hooked hoop hop hopper horizon horizontal horn horse hose hospital host
hot hotel hour house housing how however hub hue hull hum human humid
humidity hump hundred hung hungry hunt hurdle hurt hush husk hut hydrant
hydraulic hydro
ice icon idea ideal identical identify identity idle ignite ignition ignore
ignored ill illegal illustrate image imagine immediate immediately impact
impair impedance impeller implement implementation imply import important
impose improve improved improvement impulse in inch inches incident incline
inclined include included including income incoming increase increased indeed
indent index indicate indicated indicator indirect individual indoor induce
induced induction industrial industry inert inertia infant infect infer
infinite inflammable inflate inflation influence info inform information infra
infrared ingot inhabit inherit initial initially initiate inject injection
injure injury ink inlaid inlay inlet inner input inquire inquiry insert
inserted inside inspect inspected inspection inspector install installation
installed installer instance instant instead instinct instruct instruction
instrument insufficient insulate insulated insulating insulation insure intact
intake integer integral integrate integrated integrity intend intense intent
interact interaction intercept interchange interconnect interest interface
interfere interference interior interleave interlock intermediate internal
interpret interrupt intersect intersection interval intervene into introduce
invalid invariant invent inventory inverse invert inverted invest investigate
invisible invite invoke involve involved inward iron irregular is island
isolate isolated isolation issue issued it item its itself
jack jacket jagged jail jam jamb jammed jar jaw jean jet jewel jib jig job
jog jogged joggle join joined joiner joint joist journal journey joy judge
juice jump jumper junction June junior junk just justify
keel keen keep kept kerf kernel key keyboard keyhole keypad keyseat keyway
kick kickplate kid kill kilogram kilometer kind king kingpost kitchen kit kite
knee kneewall knife knob knock knockout knot know known knuckle knurl knurled
kraft
label labeled lab laboratory labor lace lack lacquer ladder lag lagged lagging
laid lake lamb lame lamp land landing landmark landscape lane language lantern
lap lapped large larger largest laser lash last late later latest lath lathe
lather lattice launch laundry lavatory law lawn lay layer layered layout
leach lead leaded leader leaf leaflet leak leakage lean leap learn lease
least leather leave lecture led ledge left leg legal legend legible length
lengthen lens less lessen lesser lesson let letter level leveled lever
liability library license lid lie life lift lifted lifter light lighting
lightly lightweight like likely limb lime limestone limit limitation limited
line linear lined liner linesman lining link linkage linked lintel lip liquid
list listed listen liter literal literally literature lithium litter little
live load loaded loader loading loaf loam loan lobby local locate located
location lock locked locker locknut lockout lockset lodge loft log logic
logical logo lone long longer longest look loop loose loosen lose loss lost
lot lotion loud lounge louver louvered love low lower lowered lowest loyal
lubricant lubricate lubricated lug luggage lumber lump lunch lung lure luster
luxury lying
machine machined machinery macro mad made magazine magic magnet magnetic
magnitude mahogany mail main mainly maintain maintained maintenance major
majority make maker male mall mallet man manage managed management manager
mandate mandrel maneuver manifold manner manual manually manufacture
manufactured manufacturer many map maple marble margin marine mark marked
marker market maroon marry marsh mask masked mason masonry mass mast master
mat match matched mate mated material math matrix matte matter mature max
maximum may maybe maze me meadow meal mean means meant meantime meanwhile
measure measured measurement mechanic mechanical mechanism media median medical
medium meet meeting meld melt member membrane memo memory men mend mental
mention menu merchant mercury merge merged meridian merit mesh messy metal
metallic meter method metric mew mezzanine mica micro microphone microscope
mid middle midnight midst might mild mile milk mill milled millwork mimic
mind mine mineral mingle mini minimal minimize minimum minor minus minute
mirror mirrored miscellaneous miss missed missile missing mission mist mistake
miter mitered mix mixed mixer mixture mobile mode model modeling moderate
modern modify modular module modulus moist moisture mold molded molding mole
molecule moment momentum money monitor monkey mono monolithic month mood moon
mop moral more moreover morning mortar mortgage mosaic most mostly motel
mother motion motive motor motorized mound mount mounted mounting mouse
mouth movable move moved movement mover much mud muddy muff muffler multi
multiple multiply multipurpose municipal mural muscle museum mush mushroom
music must mute muted mutual my myself mystery nail nailed name named namely
napkin narrow nasal nation national native natural nature navigate near nearby
nearer nearest nearly neat necessary neck need needle negative neglect
neither neon nerve nest nested net network neutral never new newly news next
nice niche nickel night nil nine nineteen ninety ninth nitrogen no noble nod
noise nominal nominate none nonetheless noon norm normal normally north
northern nose nosing not notable notch notched note notebook noted nothing
notice notify notion nozzle nuclear nucleus null num number numbered numeral
numeric numerical numerous nurse nut nylon
oak oar oasis oat obey object objective oblong obscure observe obtain obtained
obvious occasion occupy occur ocean octagon odd odor of off offend offer
office officer official offset often oil oiled oiler oilproof ok okay old
older oldest olive omit omitted on once one ongoing onion online only onto
open opened opener opening openly operate operating operation operator opinion
opponent opportunity oppose opposite optical optimize option optional or oral
orange orbit orchard order ordered ordinary ore organ organic organize
orient oriented orientation origin original originally ornament ornate orphan
oscillate other otherwise ought our ours ourselves out outcome outdoor outer
outfit outlet outline output outside outstanding oval oven over overall
overcome overflow overhang overhead overlap overlay overload overlook
overpass override oversee overshoe overshoot oversize overtime overview owe
own owned owner ownership oxford oxide oxygen ozone
pace pack package packaged packaging packed packet pad padded padding paddle
padlock page paid pail pain paint painted painter pair pale pallet palm pan
pane panel paneled paneling panic pant pantry paper par parachute parade
paragraph parallel parapet parcel pardon parent park parking parlor part
partial partially participate particle particular partition partly partner
parts party pass passage passenger passing passive password past paste pasted
patch patched patent path patio patrol pattern pause pave paved pavement
pavilion paw pawn pay payload payment pea peace peak peanut pear pearl peat
pebble pedal pedestal pedestrian peek peel peg pellet pen penalty pencil
pendant pending penetrate penetration peninsula penny pension pentagon people
per perceive percent percentage perch perfect perform performance perhaps peril
perimeter period periodic permanent permeable permit permitted perpendicular
persist person personal personnel perspective persuade pest pet petal
petroleum petty pewter phase phenomenon phone photo photograph phrase physical
physics piano pick picked picker picket pickle picnic picture pie piece
pierce pierced pier pig pigment pike pile pillar pillow pilot pin pinch pinched
pine pinion pink pint pioneer pipe piped pipeline piping pistol piston pit
pitch pitched pitchfork pivot pivoted pixel place placed plain plan planar
plane planet plank planned planner planning plant plaque plasma plaster
plastic plate plated platform platter play player plaza plea plead pleasant
please pleased pleasure pledge plenty pliable pliers plight plot plotted
plotter plow plug plugged plumb plumber plumbing plume plump plunge plunger
plus plush ply plywood pocket pod poem poet point pointed pointer poise poison
poke polar pole police policy polish polished polite poll pollen pollute
polyester polygon polygonal polymer polyline polyphase pond ponder pool poor
pop poplar porch pore porous port portable portal portion portrait pose
position positive possess possibility possible possibly post postal poster
postpone pot potential pouch pound pour poured powder power powered powerful
practical practice praise pray preach precede precise precisely precision
precast preclude predict prefer preferred prefix preheat preliminary premise
premium prepare prepared prescribe presence present preserve preset press
pressed pressure presume pretend pretty prevail prevent previous previously price
pride primary prime primed primer primitive prince principal principle print
printed printer prior prism prison privacy private prize pro probable probably
problem proceed process processed processor produce product production profess
profile profit program progress project projected projection projector prolong
prominent promise promote prompt prong proof prop propagate propel propeller
proper properly property proportion proposal propose proposed proprietary
prospect protect protected protection protective protein protest protocol
proud prove proved proven provide provided provider province provision pry
public publish published puck puddle pull pulled pulley puller pulp pulse pump
pumped punch punched puncture punish pupil purchase pure purge purple purpose
pursue push pushed pusher put putty puzzle pyramid
quad quadrant qualify quality quantity quarry quart quarter quartz quay queen
quench query quest question quick quickly quiet quill quilt quit quite quiz
quote quoted
rabbit race raceway rack radar radial radiate radiation radiator radio radius
rafter rag rage rail railing railroad rain rainbow raise raised rake ram ramp
ran ranch random range rank rapid rapidly rare rarely ratchet rate rated
ratio rationale raw ray reach react reaction read reader readily ready real
realize really realm ream reamed reamer rear reason reasonable rebuild
rebuilt recall receipt receive recent recently recess recessed recipe recite
reckon reclaim recognition recognize recommend record recorded recorder recover
recovered recovery rectangle rectangular recur recycle red reduce reduced
reduction reed reef reel refer reference referenced refine refined reflect
reflection reflector reflex reform refrain refresh refrigerate refrigerant
refrigerator refuge refund refuse refused regard regardless regime region
regional register registered regret regular regularly regulate regulation
rehabilitate reinforce reinforced reject relate related relation relative relay
release relevant reliable relief relieve reload rely remain remainder remains
remark remedy remember remind remote removal remove removed rename render
rendered renew repair repaired repeat repeated replace replaced replacement
reply report reported represent representative reproduce republic request require
required requirement rescue research resemble reserve reservoir reset reside
resident residual residue resist resistance resistant resolve resort resource
respect respond response responsibility responsible rest restaurant restore
restored restrain restrict result resume retail retain retainer retard
retire retract return reuse reveal reverse reversed review revise revised
revision revive revolve revolved reward rib ribbed ribbon rich rid riddle ride
ridge riffle rifle rig rigging right rigid rim ring rinse rip ripper ripple
rise riser risk river rivet riveted road roam roar roast rob robe robot
robust rock rocket rod rode roll rolled roller rolling roman roof roofed
roofing room root rope rose rotate rotated rotation rotor rough roughly round
rounded route router routine routing row royal rub rubber rubbish ruby rudder
rug rugged ruin rule ruled ruler rumble run rung runner running runway rupture
rural rush rust rusted rusty rut
sack sacred sad saddle safe safely safety sag said sail saint sake salad
salary sale salt salvage same sample sand sanded sander sandblast sandstone
sandwich sane sanitary sash sat satisfy saturate saturated sauce saucer
sauna save saved saver saw sawdust sawmill sawtooth say scale scaled scales
scallop scan scanner scar scarce scare scarf scatter scene schedule
scheduled schema scheme school science scientific scissors scoop scope score
scored scour scout scrap scrape scraper scratch screen screened screw
screwed screwdriver scribe scrim script scroll scrub scuff sculpt sea seal
sealed sealant seam seamless seamweld search season seat seated second
secondary secret section sector secure security sediment see seed seek seem
seen seep segment seize seldom select selected selection self sell senate send
senior sense sensor sent sentence separate separated sequence serial series
serious seriously servant serve server service servo session set setback
setting settle settled seven seventeen seventy several severe sewer sex
shackle shade shaded shadow shaft shake shallow sham shame shape shaped
share shared shark sharpen sharpens shatter shave shear sheared sheath
sheathing shed sheen sheep sheer sheet sheeting shelf shell shelter shelf
shield shift shim shin shine shingle shiny ship shipping shirt shock shoe
shoot shop shore short shorten shorter shortage shortcut shorter shot should
shoulder shout shove shovel show shower shown shred shriek shrink shroud
shrub shrug shunt shut shutter shuttle shy sick side sideboard sidelight
sidetrack sidewalk siding sieve sift sigh sight sign signal signature signed
significant silence silent silhouette silica silicon silk sill silly silt silver
similar simple simply simulate simulated simultaneous since sincere sing
single sink sinter sinus sip siphon siren sister sit site sitting situate
situated six sixteen sixty size sized skate skeleton sketch skew skewed skid
skill skilled skim skin skip skipped skirt skull slab slack slag slam slant
slanted slap slash slat slate slave sled sledge sleek sleep sleet sleeve
slew slice sliced slick slide slider sliding slight slightly slim slime
sling slip slipper slippery slit sliver slope sloped slot slotted slow slowly
sludge slug slumber slump slurry smash smear smell smile smoke smooth snap
snapped snare snarl snatch sneak sniff snip snout snow snug soak soap soar
sober social society sock socket sod soda sofa soft soften software soil
solar sold solder soldered soldier sole solely solenoid solid solidify solute
solution solve solved solver some somebody somehow someone something sometime
sometimes somewhat somewhere son song soon soot soothe sop sore sort sought
soul sound soup sour source south southern sow space spaced spacer spacing
spade span spanner spare spark sparse spatial speak speaker spear special
specialist specialty species specific specifically specification specify
specimen speck spectrum speech speed spell spelled spelling spend sphere
spherical spice spider spike spill spin spindle spine spiral spirit spit
spite splash splice spliced spline split splitter spoil spoke spoken sponge
sponsor spool spoon sport spot spotlight spout spray spread spreader spring
sprinkler sprocket spruce spur spurn spy squad square squared squash squat
squeeze squeeze squirt stab stable stack stacked stadium staff stage stagger
staggered stain stained stainless stair staircase stairwell stake stale stalk
stall stamp stamped stance stand standard standing staple stapled star starch
stare stark start starter state stated static station stationary statistic
statue status stay stayed steady steal steam steel steep steer stem stencil
step stepped stereo sterile stern stew stick sticker stiff stiffen stiffener
stifle still stilt stimulate sting stink stir stitch stock stocked stoker
stole stomach stone stool stoop stop stopper storage store stored storm story
stout stove stow straight straighten strain strainer strait strand strange
strap strapped strata strategy straw stray streak stream street strength
strengthen stress stretch stretched stretcher strict stride strike string
strip stripe striped stripped stroke strong stronger strongest struck structure
structural struggle strut stub stubborn stucco stuck stud studded student
studio study stuff stuffed stumble stump stun stunt stupid sturdy style
styled stylus sub subdivide subdivided subfloor subgroup subject submerge
submit subordinate subscribe subsequent subset subside substance substantial
substantive substitute subtle subtract subtraction succeed success successful
such suck suction sudden suddenly sue suffer suffice sufficient sugar suggest
suit suitable suite sulfur sum summarize summary summer summit summon sump sun
sunday sunk sunlight sunny sunrise sunset super superb superintendent
superior supermarket supersede supervise supply support supported supporter
suppose sure surely surface surge surplus surprise surrender surround survey
survive suspect suspend suspended suspension sustain swallow swamp swap swarm
sway swear sweat sweep sweet swell swept swift swim swing swirl switch
switchboard swivel sword swore sworn symbol symmetric symmetrical symmetry
symphony symptom sync synchronize synchronous syntax synthesis synthetic
system systems
tab table tablet tack tackle tag tagged tail tailgate tailpiece take taken
tale talent talk tall tally tame tamp tangent tank tap tape tapered tapped
target tariff tarp task taste taught tax taxi tea teach team tear tease
technical technique technology tee teeth telecom telephone telescope tell
temper tempered template temple temporary ten tenant tend tender tendon tenet
tennis tenor tense tension tent tenth term terminal terminate termination
terms terrace terrain terracotta terrazzo terrible test tested tester text
texture thank that thatch thaw the theater theft their them theme themselves
then theory there thereby therefore thermal these thesis they thick thicken
thicker thickness thief thigh thimble thin thing think third thirst thirteen
thirty this thorn thorough thoroughly those though thought thousand thread
threaded threat three threshold threw thrice thrift thrill thrive throat
throb throne through throughout throw thrown thrust thumb thump thunder
thus tick ticket tickle tide tidy tie tied tier tiger tight tighten tightly
tile tiled till tilt tilted timber time timed timer tin tiny tip tipped
tire tired tissue title to toad toast tobacco today toe toggle toil toilet
token told tolerate tolerance tolerant tolerate toll tomb tomorrow ton tone
tongs tongue tonight too tool toolbox tooling tooth toothpaste top topic
topography torch tore torn torpedo torque torrent torsion torso tort total
totally touch touched tough tour tow toward towards towel tower town toy trace
traced tracer track tract traction tractor trade trademark traffic trail
trailer train trained trainer trait trajectory tram trample tranquil transfer
transferred transform transformer transient transit transition translate
translated transmission transmit transmitter transparent transport trap trash
travel traveled tray tread treadmill treasure treat treated treatment treaty
tree trek tremble trench trend trestle trial triangle triangular tribe trick
trickle tried trigger trim trimmed trimmer trinity trinket trip triple tripod
trolley troop trophy tropical trouble trough troupe trousers trowel truck true
truly trump trunk truss trust truth try tub tube tubing tuck tuft tug tulip
tumble tumbler tummy tune tungsten tunnel turban turbine turf turkey turn
turned turner turning turnout turnover turnpike turret turtle tusk tutor
tweak tweed tweezers twelve twenty twice twig twilight twin twine twirl twist
twisted two type typed typical typically
ugly ultimate ultimately ultra umbrella unable unalloyed unaware unbalanced
unbolt unborn unbound unbroken uncertain unchanged unclear uncomfortable
uncommon uncontrolled uncover under undercut undergo underground underlay
underline undermine underneath understand understood undertake undo undone
uneasy unequal uneven unexpected unfair unfit unfold unfortunate unfortunately
unhappy uniform uniformly unify union unique unit unite united unity
universal universe unknown unless unlike unlikely unlimited unload unlocked
unmarked unmask unpack unpaid unpleasant unplug unreliable unsafe unseen
unskilled unstable unsteady unstick untie until untrue unused unusual
unveil unwanted up update updated upgrade uphold upon upper upright uproot
upset upside upstairs upstream upstroke uptake upward urban urge urgent us
usage use used useful user usual usually utility utilize utter
vacant vacate vacation vacuum vague vain valid validate validity valley
valuable value valve vane vanish vanity vapor variable variance variant
variation variety various varnish vary vast vat vault vector veer vegetable
vehicle veil vein velocity velvet vend vendor veneer vent vented ventilate
ventilation ventilator venture veranda verb verbal verdict verge verify
vermin versatile verse version versus vertex vertical very vessel vest
vestibule vet veteran veto vex via viable vial vibrate vibration vice vicinity
victim victor victory view viewer viewpoint vigil vigor vile villa village
villain vine vinegar vinyl violate violation violet violin viper virgin
virtual virtually virtue virus visa visible visibly vision visit visitor
visual visualize vital vitamin vivid vocabulary vocal voice void volatile volt
voltage volume voluntary volunteer vomit vote voter vouch voucher vow vowel
voyage vulgar vulnerable
wad wade wafer waffle wag wage wagon waist wait waiter wake walk walked
walker walkway wall walled wallet wallboard walnut wand wander want war ward
warden warehouse wares warm warmth warn warning warp warped warrant warranty
wash washed washer waste watch water waterproof watertight watt wave waver
wax way weak weaken weakness wealth wealthy weapon wear weary weather weave
web webbed webbing wedge wedged weed week weekend weekly weigh weight weighted
weird welcome weld welded welder welding welfare well went were west western
wet whack whale wharf what whatever wheat wheel wheelbarrow wheelbase where
whereas whereby wherever whether which while whim whip whir whirl whisker
whiskey whisper whistle white whittle who whoever whole wholly whom whose why
wick wicked wide widen wider widest width wield wife wig wiggle wild
wilderness will willing willow wilt win winch wind winder window windproof
windshield windy wine wing wink winner winter wipe wiped wipeout wiper wire
wired wiring wisdom wise wish wistful wit witch with withdraw withdrawn
within without witness wizard wobble woe wolf woman women won wonder
wonderful wood wooden woodscrew woodwork woody wool word wording wore work
worked worker workman workout workshop world worm worn worry worse worsen
worst worth worthy would wound wove woven wrap wrapped wrapper wrath wreath
wreck wrench wrest wrestle wring wrinkle wrist write writer writhe writing
written wrong wrought wrung
yard yarn yawn year yearly yeast yell yellow yelp yes yesterday yet yield yoke
you young younger youngest your yours yourself yourselves youth
zeal zebra zenith zero zest zigzag zinc zip zipper zone zoning zoom zoomed
`;

function buildDictionary(): Set<string> {
  const words = new Set<string>();
  for (const w of DICT_RAW.split(/\s+/)) {
    const clean = w.trim().toLowerCase();
    if (clean) words.add(clean);
  }
  return words;
}

const DICTIONARY = buildDictionary();

function isKnownWord(wordLower: string, customIgnore?: ReadonlySet<string>): boolean {
  if (wordLower.length <= 2) return true;
  if (customIgnore?.has(wordLower)) return true;
  if (DICTIONARY.has(wordLower)) return true;

  // Regular English plural / verb / adverb suffixes over base dictionary stems.
  if (wordLower.endsWith("ies") && wordLower.length > 4) {
    if (DICTIONARY.has(wordLower.slice(0, -3) + "y")) return true;
  }
  if (wordLower.endsWith("es") && wordLower.length > 3) {
    if (DICTIONARY.has(wordLower.slice(0, -2))) return true;
  }
  if (wordLower.endsWith("s") && !wordLower.endsWith("ss") && wordLower.length > 3) {
    if (DICTIONARY.has(wordLower.slice(0, -1))) return true;
  }
  if (wordLower.endsWith("ied") && wordLower.length > 4) {
    if (DICTIONARY.has(wordLower.slice(0, -3) + "y")) return true;
  }
  if (wordLower.endsWith("ed") && wordLower.length > 4) {
    if (DICTIONARY.has(wordLower.slice(0, -2)) || DICTIONARY.has(wordLower.slice(0, -1))) return true;
  }
  if (wordLower.endsWith("ing") && wordLower.length > 5) {
    const stem = wordLower.slice(0, -3);
    if (DICTIONARY.has(stem) || DICTIONARY.has(stem + "e")) return true;
  }
  if (wordLower.endsWith("ly") && wordLower.length > 4) {
    const stem = wordLower.slice(0, -2);
    if (DICTIONARY.has(stem) || DICTIONARY.has(stem + "e")) return true;
  }
  if (wordLower.endsWith("er") && wordLower.length > 4) {
    const stem = wordLower.slice(0, -2);
    if (DICTIONARY.has(stem) || DICTIONARY.has(stem + "e")) return true;
  }
  return false;
}

function shouldIgnoreToken(rawToken: string): boolean {
  if (rawToken.length <= 2) return true;
  if (/\d/.test(rawToken)) return true;
  // All-caps CAD abbreviations (TYP, HVAC, NTS, MEP, VIF, UNO, OAL...)
  if (rawToken === rawToken.toUpperCase() && rawToken !== rawToken.toLowerCase()) return true;
  return false;
}

function levenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 2) return 3;
  const dp = new Array<number>(n + 1);
  for (let j = 0; j <= n; j++) dp[j] = j;
  for (let i = 1; i <= m; i++) {
    let prev = dp[0]!;
    dp[0] = i;
    let rowMin = dp[0]!;
    for (let j = 1; j <= n; j++) {
      const cur = dp[j]!;
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j]! + 1, dp[j - 1]! + 1, prev + cost);
      prev = cur;
      if (dp[j]! < rowMin) rowMin = dp[j]!;
    }
    if (rowMin > 2) return 3;
  }
  return dp[n]!;
}

/** Match the casing style of `source` onto `candidate`. */
export function matchCase(source: string, candidate: string): string {
  if (!source) return candidate;
  if (source === source.toUpperCase()) return candidate.toUpperCase();
  if (source[0] === source[0]!.toUpperCase() && source.slice(1) === source.slice(1).toLowerCase()) {
    return candidate[0]!.toUpperCase() + candidate.slice(1).toLowerCase();
  }
  return candidate.toLowerCase();
}

/** Return up to `limit` spelling suggestions sorted by edit distance. */
export function suggestSpelling(word: string, limit = 5): string[] {
  const lower = word.toLowerCase();
  if (!lower) return [];
  const scored: { word: string; dist: number; lenDiff: number }[] = [];
  for (const cand of DICTIONARY) {
    if (Math.abs(cand.length - lower.length) > 2) continue;
    const d = levenshtein(lower, cand);
    if (d <= 2) {
      scored.push({ word: matchCase(word, cand), dist: d, lenDiff: Math.abs(cand.length - lower.length) });
    }
  }
  scored.sort((a, b) => a.dist - b.dist || a.lenDiff - b.lenDiff || a.word.localeCompare(b.word));
  return scored.slice(0, limit).map((s) => s.word);
}

export interface SpellIssue {
  readonly word: string;
  readonly start: number;
  readonly end: number;
  readonly suggestions: readonly string[];
}

/** Find misspelled word tokens in a string with exact character offsets. */
export function findSpellingIssues(
  text: string,
  opts?: { customIgnore?: ReadonlySet<string> },
): SpellIssue[] {
  const issues: SpellIssue[] = [];
  const wordRe = /[A-Za-z][A-Za-z']*/g;
  let match: RegExpExecArray | null;
  while ((match = wordRe.exec(text)) !== null) {
    const start = match.index;
    const end = start + match[0].length;
    // Skip CAD alphanumeric tokens glued to numbers (e.g., "M10x", "25mm") or inside <> fields
    const charBefore = start > 0 ? text[start - 1]! : "";
    const charAfter = end < text.length ? text[end]! : "";
    if (/\d/.test(charBefore) || /\d/.test(charAfter)) continue;
    const token = match[0].replace(/^'+|'+$/g, "");
    if (!token || shouldIgnoreToken(token)) continue;
    const lower = token.toLowerCase().replace(/'s$/, "");
    if (!isKnownWord(lower, opts?.customIgnore)) {
      issues.push({
        word: match[0],
        start,
        end,
        suggestions: suggestSpelling(match[0]),
      });
    }
  }
  return issues;
}

export type SpellTarget =
  | { readonly entityId: EntityId; readonly kind: "text"; readonly label: string; readonly text: string }
  | { readonly entityId: EntityId; readonly kind: "dim-override"; readonly label: string; readonly text: string }
  | {
      readonly entityId: EntityId;
      readonly kind: "table-cell";
      readonly row: number;
      readonly col: number;
      readonly label: string;
      readonly text: string;
    }
  | {
      readonly entityId: EntityId;
      readonly kind: "block-attr";
      readonly attrTag: string;
      readonly label: string;
      readonly text: string;
    };

/** Collect all editable annotation text targets in the current drawing space (or selection). */
export function collectSpellTargets(
  drawing: Drawing,
  scopeIds?: ReadonlySet<EntityId>,
): SpellTarget[] {
  const targets: SpellTarget[] = [];
  const filter = scopeIds && scopeIds.size > 0 ? scopeIds : null;

  for (const e of drawing.all()) {
    if (filter && !filter.has(e.id)) continue;
    if (e.type === "text" && e.content.trim()) {
      targets.push({ entityId: e.id, kind: "text", label: t("cmd.draw.text.title"), text: e.content });
    } else if (e.type === "dimension" && e.textOverride && e.textOverride.trim()) {
      targets.push({
        entityId: e.id,
        kind: "dim-override",
        label: t("propBar.aria.dimTextOverride"),
        text: e.textOverride,
      });
    } else if (e.type === "table") {
      for (let r = 0; r < e.cells.length; r++) {
        const row = e.cells[r]!;
        for (let c = 0; c < row.length; c++) {
          const val = row[c]!;
          if (val.trim()) {
            targets.push({
              entityId: e.id,
              kind: "table-cell",
              row: r,
              col: c,
              label: `Table R${r + 1}C${c + 1}`,
              text: val,
            });
          }
        }
      }
    } else if (e.type === "blockref" && e.attributes) {
      for (const [tag, val] of Object.entries(e.attributes)) {
        if (val.trim()) {
          targets.push({
            entityId: e.id,
            kind: "block-attr",
            attrTag: tag,
            label: `Attribute ${tag}`,
            text: val,
          });
        }
      }
    }
  }
  return targets;
}

function updatedEntityText(e: Entity, target: SpellTarget, nextText: string): Entity | null {
  if (e.type === "text" && target.kind === "text") {
    return { ...e, content: nextText };
  }
  if (e.type === "dimension" && target.kind === "dim-override") {
    return { ...e, textOverride: nextText };
  }
  if (e.type === "table" && target.kind === "table-cell") {
    const nextCells = e.cells.map((row, r) =>
      r === target.row ? row.map((cell, c) => (c === target.col ? nextText : cell)) : row,
    );
    return { ...e, cells: nextCells };
  }
  if (e.type === "blockref" && target.kind === "block-attr" && e.attributes) {
    return {
      ...e,
      attributes: { ...e.attributes, [target.attrTag]: nextText },
    };
  }
  return null;
}

/** Read current string value for a `SpellTarget` from the live drawing. */
export function readSpellTargetText(drawing: Drawing, target: SpellTarget): string | null {
  const e = drawing.get(target.entityId);
  if (!e) return null;
  if (e.type === "text" && target.kind === "text") return e.content;
  if (e.type === "dimension" && target.kind === "dim-override") return e.textOverride ?? null;
  if (e.type === "table" && target.kind === "table-cell") {
    return e.cells[target.row]?.[target.col] ?? null;
  }
  if (e.type === "blockref" && target.kind === "block-attr") {
    return e.attributes?.[target.attrTag] ?? null;
  }
  return null;
}

/**
 * Replace the substring `[start, end)` in `target` on `drawing`, recording an
 * undoable step when `history` is supplied. Returns the updated string or null.
 */
export function applySpellReplacement(
  drawing: Drawing,
  target: SpellTarget,
  start: number,
  end: number,
  replacement: string,
  history?: History,
): string | null {
  const beforeEnt = drawing.get(target.entityId);
  const currentText = readSpellTargetText(drawing, target);
  if (!beforeEnt || currentText === null) return null;

  const nextText = currentText.slice(0, start) + replacement + currentText.slice(end);
  const afterEnt = updatedEntityText(beforeEnt, target, nextText);
  if (!afterEnt) return null;

  if (history) {
    const cmd: Command = {
      label: t("cmd.annotate.spell.title"),
      do: () => drawing.replace(afterEnt),
      undo: () => drawing.replace(beforeEnt),
    };
    history.execute(cmd);
  } else {
    drawing.replace(afterEnt);
  }
  return nextText;
}
