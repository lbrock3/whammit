# Just Tap It In

Links-386-style golf in the browser, with online multiplayer. You get the Links 386 swing meter (press and hold, or the classic three clicks), a scene drawn from your ball, an overhead hole map and a paper-style scorecard. Friends join with a game code or a link. **Nobody installs anything.** It runs in Safari, Chrome, Edge and Firefox on Macs, PCs, Chromebooks and iPads. Phones work too; turn them sideways.

## How it works

- `server.js` is a small Node app. It serves the game, relays chat, introduces voice-chat players to each other, and runs the game rooms with Socket.IO, which uses WebSockets and switches to a slower backup connection automatically if a host blocks them.
- The **server is the referee**. It simulates every shot (wind, spin, bounces, trees, the cup) and sends the finished ball flight to every player, so everyone sees exactly the same shot.
- The browser draws the 3D view, the swing meter, the map and the scorecard.
- Rooms live in memory, so no database is needed. If someone's connection drops or they refresh the page, they're put back into their game. If an absent player's turn comes up, they pick up that hole after a minute so everyone else can keep playing.

## Run it on your computer

```bash
npm install
npm start
```

Then open http://localhost:3000. To test multiplayer by yourself, open a second browser window (or a private window) and join with the code.

## Playing

1. Type your name, pick a course and click **Start a new game**. To share one device, type several names separated by commas and take turns.
2. Send friends the 4-digit **game code** (like `4827`) or the **Copy link** link.
3. When everyone shows up in the list, click **Tee off**.

| Action | Keyboard / mouse | Touch |
|---|---|---|
| Swing (Links 386 style, the default) | **Hold Space** for the backswing, **let go** to set power, **press** again at the snap line | Hold the round gauge, let go, tap at the snap line |
| Swing (three clicks, Menu → Swing) | **Space**: start → set **power** → hit the **snap line** | Tap the round gauge three times |
| Shot shape: Draw, Fade, Hook, Slice, Chip, Flop | **D** cycles them | The buttons beside the gauge |
| High / Normal / Low trajectory | **H** cycles them | The buttons beside the gauge |
| Aim | Click in the view, or click/drag on the hole map to place the aiming marker; **←/→** to nudge (hold Shift for fine) | Tap the view, or tap/drag on the map |
| Rotate 15° left / right | **Q / E** | ↺ ↻ on the gauge |
| Face the pin again | **F** | **To pin** button, Menu |
| Take a mulligan (when allowed) | **U** | Mulligan button |
| Keep the shot (when asked about a mulligan) | **K** (or **Enter**) | Keep shot button |
| Change club | **↑/↓** | **+ / −** on the gauge |
| Hole map / Scorecard / Green grid | **M** / **Tab** / **G** | Menu / Scorecard / Menu |
| Menu (map, grid, leave the game) | **Esc** | Menu |
| Putting line (Wuss only) | **L** | Show line |
| Next hole (host) | **N** (or **Enter**) | Next hole button |
| Chat | **T**, type, **Enter** | Chat button |
| This list of keys, on screen | **?** | **Keys [?]** button under the hole card, or Menu |

On a computer the buttons show their keys too: **Mulligan [U]** and **Keep shot [K]** after a shot, **Next hole [N]**, **Back to the clubhouse [Enter]** and **Close [Tab]** on the scorecard. A touch-screen laptop such as a Surface counts as a computer, and an iPad shows them as soon as you type on a keyboard.

### Sidehill lies

An uneven lie now moves the ball left or right. With the ball **above your feet** the face sits closed: the ball starts left and draws (about 8 yds left on a 150-yard shot from a 4% slope). With it **below your feet** it starts right and fades the same amount. Chips and flops feel half of it; the tee box is always flat. The lie box at the bottom left shows the slope in gold beside the lie, e.g. **Fairway 4% above feet**, or **5% above · 3% down** when the ground also runs uphill or downhill along the shot, and its second line says which way and roughly how far it will move the ball (**Pulls left ~8 yds**). It follows your aim, so turning changes the reading.

### Club suggestions

At the start of each shot the game picks the club for you by flying every club's full swing from your ball in today's wind, from your actual lie, over the real ground: into a 15 mph wind a 151-yard shot that is normally an 8 iron gets a 6 iron, downwind a 9 iron. Rough, pine straw, sand (and the sand wedge's explosion), sidehill lies and up- or downhill shots are all counted. Trees are left out, so it's the club for the distance, not for the trouble in the way. In a bunker it hands you the **sand wedge** whenever the sand wedge can reach from there (about 75 yds of carry out of the sand); only a fairway bunker farther out than that gets a longer club.

### Short chips

Chips run on the putting meter's slow speed whatever club you hold, and a chip's distance builds more gently at the bottom of the meter, so a very short chip is a comfortable quarter swing instead of a flick that has to be stopped a few per cent up the meter. A 7 iron chip of about 8 yds is now around 25% power (was under 10%), a pitching wedge's about 30%, a lob wedge's about 40%. A full chip still goes as far as before, and the power mark on the gauge follows the change.

### Hook, slice and flop

Beside Draw, Straight and Fade there are now the big curves and a lob:

- **Hook**: starts well right of the aim line and bends hard left, lower and with less spin, so it runs out. About 15 yds of curve with a 7 iron, 20 with a driver.
- **Slice**: starts left and peels away right, higher and with more spin, so it comes up a little short. About 20-30 yds of curve.
- **Flop** (pitching, sand and lob wedges only): the face laid wide open, the ball pops almost straight up and lands soft and steep with very little run. A full flop carries about 57 yds with the pitching wedge, 40 with the sand wedge and 27 with the lob wedge; the gauge shows the reach.

**D** cycles Straight, Draw, Fade, Hook, Slice, Chip, Flop (skipping any the club can't play). High/Low don't apply to chips and flops.

### Leon Mode

Make a double bogey or worse (a pick-up counts) and Leon Mode kicks in on the next hole: you have to tee off with a **Ping Beryllium Copper 5 iron**, and it's a worm burner. The ball never gets more than a foot or two off the ground; it skips a few times and scuttles along the turf for **about 150 yards**, whatever the power. The timing of the snap still sends it left or right, rough and pine straw slow it down a little, a bunker or the water stops it, and a tree trunk in the way knocks it back. The club is locked for that shot (the gauge reads PING BeCu 5 IRON) and a red banner tells everyone. After the tee shot you play the hole as normal. The host can switch it off in the lobby (**Leon Mode: Off**); tournament rounds never use it.

### PGA Tour distances

The host can set **Distances: PGA Tour** in the lobby (tournaments have the same choice). Every full swing then carries about 15% past the PGA Tour averages from TrackMan's published tour numbers: driver about 324 yds, 3 wood 287, 5 wood 271, 3 iron 251, 4 iron 241, 5 iron 230, 6 iron 216, 7 iron 202, 8 iron 190, 9 iron 176, pitching wedge 163, sand wedge 118, lob wedge 94, and the Devastator about 372 (**Standard** is 250 with the driver, 156 with the 7 iron and so on). Half swings, fades, draws, punches and the wind scale from those numbers, and the gauge, the power guide and the club suggestions all use them. Past 110% power the short irons and wedges gain little more: the extra spin balloons the ball. Chips, flops, putts and Leon Mode's worm burner stay the same.

### Auto save: closing the laptop mid-round

Every round in progress is saved on the server after each shot (in `DATA_DIR/saves`, next to the tournament leaderboards). Close the laptop, the browser or the tab halfway round and nothing is lost:

- **Same tab, computer woke up:** the game reconnects by itself and carries on from the same shot.
- **Browser or tab closed:** open the site again and the title screen shows **Resume your round** (with the course, the hole and how long ago), which puts you back on the same shot with the same scorecard.
- **The server restarted** (GoDaddy recycles idle apps): the round is read back from its save when you return.

A player who is away isn't made to pick up the hole while nobody else is waiting; in a game with friends still playing, an absent player's turn is still skipped after a minute so the others can carry on. Saved rounds can be resumed for 14 days. Tournament rounds keep their rule: one left alone for 30 minutes is marked DNF.

### The screen

The look borrows from TV golf broadcasts and Links 2001:

- **Top left:** the hole tag, the player who's up (difficulty, shot number, distance, score), and everyone else's score and status.
- **Top right:** the hole map with every ball, the aim line and a small striped **aiming marker**. Click or drag on the map to put the marker exactly where you want the ball to go; the crosshair in the 3D view moves to the same spot, and other players see it. The **⤢** button opens a large top view for precise aiming (– shrinks it again).
- **Rotate:** to hit out of the trees sideways or back toward the fairway, turn 15° at a time with **Q / E**, the ↺ ↻ buttons beside the gauge, or the Menu. The view turns with you, and other players' screens follow. **F**, the **To pin** button under Low/Fade, or Menu → Face the pin aims the shot straight at the flag.
- **Bottom left:** a side-view picture from the ball up or down to the flag, with the rise or fall and the distance. On putts it splits the putt into thirds, like Links. Under it are the wind (speed plus "left to right, helping" in words) and your lie (and how much distance it costs).
- **Bottom right:** the round swing gauge. The snap line is at the bottom, and power runs clockwise up the left side with 100% at about 2 o'clock, then the red overswing zone to 120%. Your club and its full distance are in the middle.
- **Bottom center:** Chat, Voice, Scorecard and Menu.

### Graphics

The 3D view is drawn the way Links drew it: one still picture for each shot, redrawn when you turn. That leaves time for a detailed picture. The **enhanced** look (the default) draws at full screen resolution, with sunlight on the slopes, soft tree shadows across the fairways, mowing stripes, close-up grass and sand texture, clouds and distance haze, water that reflects the sky, and shaded loblolly pines, oaks and dogwoods. A view takes about a third of a second to draw on a typical laptop.

**Menu → Graphics** switches to the **classic 386** look, the chunky 640×480 style of the original, and back. Each player picks their own, and the game remembers the choice.

**Full screen:** the game picture widens to fit the window, from 4:3 out to 2:1, so a widescreen monitor or a phone held sideways is filled edge to edge with no black bars. The camera keeps its zoom, so a wider screen shows more of the course to each side, and the swing gauge and buttons stay at the edges. **Menu → Screen** switches back to the original 4:3 Links 386 picture, and the game remembers the choice.

### The swing

1. **First click** starts the backswing.
2. **Second click**, at the top, sets the **power**. 100% is the club's full distance (shown in the panel). You can keep going into the red zone up to **120%** for extra distance.
3. **Third click**, at the bottom, is the **snap line**. Right on it sends the ball straight. Early **hooks** it left; late **slices** it right.

The swing works the way Links 386 does: press and hold to wind the backswing, let go at the power you want, then press once more as the meter comes down to the snap line. If you hold past the top, the meter keeps going into the red overswing zone, and at 120% it starts down on its own. Menu → **Swing** switches to three clicks instead (start, power, snap), and the game remembers your choice.

**Shot types.** Like Links 386, every full shot can be a **Draw**, **Straight**, **Fade** or (with irons and wedges) a **Chip** (the buttons beside the gauge, or **D** to cycle). A draw starts about 2° right of where you aim and curves back left, finishing about 5 yards left of the aim line with a driver or 7 iron and 3 with a wedge; a fade does the opposite. Use them to bend the ball around trees or doglegs. A **Chip** is a short, low swing that lands and runs: a full chip goes about 20 yards with a lob wedge, 30 with a pitching wedge, 40 with a 7 iron and 50 with a 4 iron, so, as in Links, you pick the distance mostly with the club. Chips are also more forgiving of a mistimed snap. Each turn starts on Straight.

**Sidehill lies.** As in Links 386, a ball above your feet draws (curves left) and a ball below your feet fades: about 3 to 4 yards on a 7 iron from a 4% side slope.

The meter's speed depends on the club. It runs fastest for the driver (and the Devastator) and slows evenly with each shorter club, about 6.2% per club: the 7 iron swings at 57% of driver speed and the lob wedge at 26%. Putters are slower, at 36%, for a fine touch on the greens.

The meter moves at the same speed on the way back (after the first click) and on the way down (after the second).

Swinging over 100% raises the stakes: at 110% a mistimed third click curves 1.3 times as much, and at 120% 1.6 times as much. A perfect click at 120% still flies straight.

### Ball physics

The ball behaves like a real one, the way Links 2001 set out to do:

- **Flight.** Drag and lift come from the ball's speed and spin, and the spin fades as it flies. Launch angles and spin rates follow TrackMan PGA Tour averages for each club, and the model was fitted to the tour's carry, peak height and landing angle (`tools/fit_aero.mjs`). A driver flies low and long and lands at about 41°; a wedge climbs and drops in at about 50°.
- **Wedge spin.** Full swings match the tour figures: 9,300 rpm for the pitching wedge (TrackMan's tour average is 9,304), about 10,000 for the sand wedge and 10,400 for the lob wedge. On short shots each kind of shot now follows measured numbers.
  - **Pitches:** a wedge keeps more of its spin on a mid-length pitch than it loses in speed, but its spin falls off again on a short one (`spinScale`). A 50-yard sand wedge spins about 7,300 rpm; measured 50-yard pitches run about 6,700 to 8,500. A 60-yard lob wedge spins about 9,500; a tour player's 58° wedge measured about 9,300. A 30-yard pitch spins about 4,700 to 5,400 depending on the wedge; the median for pros' 30-yard pitches is 4,660. Pitches also launch higher than the full swing, up to about 4° at 30 yards (`launchScale`); the pros' 30-yard median launch is 33°. So a 50-yard sand wedge peaks at about 28 ft (measured: about 32) and comes down at 41° instead of 38°. Irons and woods still scale with speed.
  - **Chips:** spin follows launch angle, after TrackMan's chipping study (`chipRpm`). A low 6° chip spins about 1,000 rpm and a high 35° one about 3,750, so a lob-wedge chip spins about 2,800 rpm and a 7-iron chip about 1,600. Before, every chip got half the club's spin for its speed, a few hundred to 1,800 rpm.
  - **Flops:** a flop now spins less than a pitch of the same speed (`FLOP_SPIN`, 0.75), because the open face lets the ball slide up it. A tour player's 30-yard flop measured 4,100 rpm at a 51° launch, and the game's is about 4,000. Before, a flop got 35% extra spin. It still stops because it comes down so steeply.
  - **Distances:** carries are within a yard of before.
- **Hooks and slices.** A mistimed snap closes or opens the face. The ball starts off line and the spin axis tilts, so it curves the way a real hook or slice does. Long clubs curve more than wedges for the same miss. When a sidehill lie or a mud ball will move the ball left or right, the lie panel at the bottom left shows an arrow bending that way, in three steps of severity: mild (under 6 yds) a gentle gold curve, moderate (6 to 14 yds) an orange bend, and severe (15 yds and more) a hard red hook or slice with a thicker line. The Hook, Draw, Straight, Fade and Slice buttons each show a small icon of the ball's flight as a right-handed player sees it from behind. A draw starts right and curves back left, a hook starts farther right and bends hard left, and a fade and a slice do the same the other way.
- **Wind.** It pushes on the real flight, so it hurts most on high, spinny shots: about 12 yards into a 10 mph wind with a 7 iron, less with a driver. A helping wind adds less than a headwind takes away.
- **Landing.** A spinning ball hitting turf (Penner's model). It was first tuned to what Links 2001 does, measured from a full round of its pros' shots. The greens now use Penner's own friction, about 0.4 (it was 0.18). The turf also gives more under a soft landing: below full-shot speed, the tilt of the dent falls off as speed^0.3 instead of in step with speed. Before, a 50-yard pitch skidded on 10 to 11 yards like a putt. Now a 50-yard sand wedge hops once and checks, finishing about 5 yards past where it lands, a 50-yard lob wedge about 1 and a 20-yard lob wedge about 3½. Bounce-and-run chips with irons still run out. On a medium green: drives land and run about 15 to 19 yards; long irons release 13 to 15 yards, a 7 iron about 6, an 8 iron about 2, a 9 iron under a yard, and full wedges stop where they land. Fast running balls dig into the grass and slow down sooner than a putt would. Full wedges spin back only on soft greens. Chips with little spin roll out, about three times their carry with an 8 iron and about the same as their carry with a sand wedge, like Links.
- **Lies.** From the rough grass gets between club and ball, so the shot comes out with less spin, flies a little shorter and runs out (a "flyer"). Fairway bunkers kill distance; wedges play an explosion shot.

After every shot the banner shows the lie, how far the ball flew in the air and the total distance, like Links' post-shot panel.

### Difficulty

Each player picks a difficulty on the opening screen, and it shows next to their name, so a kid on Wuss can play against a parent on Big Dawwg.

| Difficulty | Perfect zone around the snap line | Hook/slice from a miss |
|---|---|---|
| Wuss | very wide (5% of the meter either side) | a quarter as much |
| Normal | wide (2.5% either side) | 0.7 times as much |
| Big Dawwg | narrow (1.2% either side) | 1.3 times as much |

(Compared with the game's first version, which used 2.5% / 1% / 0.5% zones and a third / full / 1.8 times the curve.)

### Wind, green speed and green firmness

The host picks the conditions in the lobby (in a one-player game, that's you). Everyone else sees them listed under the course name, and the host's choices are remembered for the next game they host.

| Wind | Speed each hole |
|---|---|
| Calm | no wind |
| Light | 0–6 mph |
| Normal | 0–15 mph (the default) |
| Strong | 10–20 mph |
| Gale | 18–30 mph |

| Green speed | Stimp | What changes |
|---|---|---|
| Slow | 8 | putts die quickly and break less |
| Medium | 10 | the default; the putter distances are rated here |
| Fast | 12 | the same stroke rolls about 20% farther |
| Tournament | 14 | about 40% farther, with the most break |

| Green firmness | What changes |
|---|---|
| Soft | greens hold: mid irons stop fast and wedges spin back more |
| Medium | the default |
| Firm | long irons and fairway woods release and run across the green |

The putters are rated on a medium green, so on faster greens each one reaches farther (the gauge shows the real distance, e.g. Mid · 63 ft on tournament greens) and you need a softer stroke. Approach shots also release more on fast greens. The putting line, the slope arrow and the contour grid all account for the speed. The lie panel shows the speed while you putt.

### Rain, mud balls and Links Misery

The host's **Weather** pick in the lobby (and for a tournament):

- **Dry**: as before, the Wind, Green speed and Green firmness picks decide.
- **Rain (mud balls)**: the turf is wet, so the ball plugs and stops sooner off the greens. The greens play 1.5 slower on the stimp and are softer. A ball that comes down in the fairway or rough may pick up mud (about a third of the time in the fairway, half in the rough). The lie panel then says which side the mud is on: the next full shot curves away from it, as much as a slice on a long iron, and flies a little shorter. A ball on the green is marked and cleaned. A mulligan puts the mud back the way it was. On a wet hole the sky clouds over grey, the light goes flat and rain falls across the view, slanting with the wind. This happens in both graphics modes, including the squall holes in Links Misery.
- **Links Misery**: championship links weather that changes from hole to hole. Every hole has 20–45 mph wind and lightning-quick, firm greens (stimp 14.5–16.5). About one hole in three gets a rain squall instead: wet turf, softer greens around stimp 14, and mud balls. The hole banner names each hole's conditions, and Misery overrides the Wind and Green picks, which grey out. In a tournament, every player gets the same conditions on each hole.

### Punch shots

Every iron and wedge (3 iron to lob wedge) has a **Punch** above High / Normal / Low (H cycles through them). It's a three-quarter knockdown that flies about half as high with little spin. It carries about 80% of the club's distance, stays under the wind and the branches, and runs out when it lands. Woods switch a punch to Low.

### Mulligans

**High and low shots.** Beside Draw / Straight / Fade, pick **High**, **Normal** or **Low** (or press **H**). A low shot is a punch: it launches about 28% lower with less spin, carries about 6% less at full power, runs out much further and rides under the wind (a 15 mph crosswind moves a low driver about 15 yds instead of 23, and into the wind it carries further than a normal one). A high shot launches about 25% higher with more spin, carries about 2% less, peaks well above the trees and stops almost where it lands, but the wind moves it more. The gauge shows each club's carry for the trajectory you pick. Chips and putts aren't affected; each shot starts on Normal.

**Putts hit far too hard bounce out.** A putt that reaches the hole slowly enough drops (up to about 1.75 yd/s). One going faster that crosses the middle of the cup hits the back wall, hops up and out (1-3 inches high), and rolls on at about half speed, knocked a little sideways if it came in off centre, with a rattle and a "bounced out" message. Fast putts that only catch the edge lip out as before. The cup is checked along the ball's whole path, so even very fast putts can't skip over it.

**Drives aim at the ideal landing spot.** On par 4s and 5s the tee shot starts aimed where the game's own ball physics, in that hole's wind, find the best drive: the widest part of the fairway as close to the pin as it gets, with room for a slight miss, clear of trees, bunkers and water (`shared/drive_plan.js`). If that's a shorter drive than full power, the power guide's tick on the gauge shows how hard to hit it. Change the aim and the guide goes back to normal.

The host can allow mulligans in the lobby: **No mulligans** (the default), **1 per hole**, **3 per round** or **Unlimited**. After you hit a shot, the view stays where your ball stopped and asks whether to take a mulligan: **Mulligan** (or **U**) or **Keep shot** (or **K** / **Enter**), before it moves on to your next shot. If you keep it, a gold **Mulligan** button stays beside Chat (or press **U**) until the next shot is played. It puts your ball back where it was and takes the stroke off, as if the shot never happened. You don't have to wait for the ball to stop: while your shot is still in the air or rolling, press **U** (or tap the gold **Mulligan** button above Chat) and the shot is cut short and replayed. A shot that leaves the ball in tap-in range can still be taken back too, even when the tap-in finished the hole. You can use it until the next shot is played, and only for your own shot. The button shows how many you have left, and the scorecard shows how many each player has used. Rounds with mulligans are just for fun: official rounds don't allow them.

The host can also allow **tap-ins** in the lobby: **Off** (the default), **Inside 1 ft**, **Inside 2 ft** or **Inside 3 ft**. When a shot stops closer to the hole than that, the ball is knocked in for one more stroke, so nobody has to putt the short ones. Tournament rounds never use tap-ins.

The host also picks the **Tees**: **Back tees** (the default, the courses' longest tees) or **Regular men's tees**. Augusta's regular tees are its member tees (6,370 yds in the game vs 6,365 on the club's scorecard), Bowden's and Woodland's their White tees (6,001 vs 5,984 and 5,802 vs 5,834). They're the mapped tee boxes on each hole that match the scorecard; where a hole's regular tee is within 10 yds of the back tee, both play from the back tee, and on Augusta 8 and Bowden 8 and 12, where the map had no forward box, one was laid on the hole's line at the scorecard distance. Tournament rounds always use the back tees. `node tools/add_tees.mjs courses/x.json <key>` adds regular tees from the yardages in `tools/data/regular_tees.json`; run `tools/clear_play_lines.mjs` after it (it checks the tee shots from every set of tees).

The host also picks which **Holes** to play: **All holes**, **Front 9**, **Back 9**, or **Pick holes...**, which shows a box for each hole of the course (all ticked to start; untick the ones to skip). Picked holes are played in course order, and the scorecard shows their real hole numbers. Tournament rounds always play every hole.

### Tournaments and official rounds

A tournament lets everyone play the same course under the same conditions without being online at the same time. It's like an offline tournament where each player turns in a card.

1. **Host it:** on the clubhouse screen, choose **Tournaments**, give it a name, and pick the course, wind, green speed and difficulty (everyone on one difficulty, or each player picks and it's shown on the board). You get a code like `OPEN-4827` and a link to send out. Mulligans are always off.
2. **Play it:** each player opens the link (or types the code under Tournaments) and chooses **Play my official round**, alone or with others who join that round's game code. The lobby locks the course and conditions to the host's choices.
3. **The card is posted automatically.** The server plays every shot, so it writes each player's scores to the leaderboard hole by hole. There's nothing to upload and nothing that can be edited afterward. Everyone gets the **same pin positions and the same wind on each hole**, so the scores are fair to compare.
4. **The leaderboard** updates live for anyone viewing it: finished cards ranked by total (F), rounds in progress (thru N), WD if someone quit and DNF if a round was abandoned. When a round ends, the scorecard has a **See the leaderboard** button.

Each name posts one card per tournament. The host (on the device that created the tournament) sees a **×** on each row to take a card off the board, for example so someone whose round was cut short can play again, and can delete the whole tournament.

### Chat and voice

- **Chat:** type in the box in the lobby. On the course, press **T** or tap **Chat** to open the chat window. **Drag its title bar** to put it anywhere, **drag the gold corner** to resize it, press **–** to minimize it to a small bar (with an unread count) and **×** to close it. The game remembers where you put it, its size, and whether it's minimized. While it's closed or minimized, new messages pop up briefly above the buttons, and the Chat button turns gold with the number of unread messages. Typing in the chat never moves your club or swings.
- **Chat style:** Menu → **Chat** switches between the **text box window** described above and **fading lines**. With fading lines there's no window: new messages appear over the bottom of the view and fade after about 10 seconds. Press **T** or tap **Chat** to get a one-line box, type, and press **Enter** to send (**Esc** cancels). While you type, the last six messages stay up above the box. Each player picks their own style, and the game remembers it.
- **Voice:** click **Join voice** in the lobby or on the course, and allow the microphone. **Mute** silences you, and the strip at the bottom of the screen shows who's on voice. Names light up green when someone is talking. Audio goes directly between players' devices, not through the server. Voice needs the **https://** address, which GoDaddy provides automatically when you publish. Use headphones if you hear an echo.

### The Devastator

Make a **birdie or better** and you earn the **Devastator** for the next hole. It's a bonus driver that carries **300 yards** at 100%, 50 more than the regular driver, and about 360 at 120%. The hole opens with an announcement, the club shows in red in your panel, and its shots fly with an orange trail. It's picked for you on the tee when the hole is long enough. It lasts for that one hole, so make another birdie to keep it. A birdie on the last hole doesn't carry over.

Make an **eagle or better** and you earn the **Double Devastator** instead: the same club with **15% more power**, carrying about **345 yards** at 100% (around 415 at 120%). The hole opens with a double fanfare, your panel shows "★★ Double Devastator unlocked (+15% power)", the gauge says DBL DEVASTATOR with its longer carry, and the default drive aim plans for the extra distance. It lasts one hole, like the Devastator.

**Green grid (every difficulty).** When you have the putter out, grid lines one yard apart are draped over the putting surface. The default is the **Links 386 style**: plain white lines with the green's rise and fall exaggerated three times (measured from your ball), so you read the break the way Links players did, by looking at the squares between the ball and the hole. Level ground gives straight, even lines; where the lines tilt and drop to one side, the putt breaks that way, and the break adds up over every square the ball crosses, most of all near the hole where the ball is slow. Menu → **Grid style** switches to **height colours** (like Links 2001): the lines are coloured by height compared with the cup (blue and purple lower, green level with the cup, yellow, orange and pink higher), with a colour scale on the left from 12 inches below the cup to 12 above. Putts are aimed with a red-and-white striped pole and a white line from the ball. **Drag the pole anywhere on the green**: a yellow arrow at its foot points downhill at that spot, longer on steeper ground and labeled with the slope (for example 1.8%), and a tag above it shows its distance from your ball. Other players see the pole move as you drag it. Turn it on or off with **G** or the **Grid** button; the game remembers your choice. The grid also shows for **chips and pitches**: any shot from within 60 yds of the pin, whatever the club, so you can read where the ball will roll once it lands (off the green, the exaggeration is measured from the pin's height). Chips and pitches from off the green within 60 yds of the pin get the same **striped aiming pole** as a putt: drag it onto the green where you want the ball to finish, and its arrow shows the slope there, its tag the distance in yards. The suggested power on the gauge is then the power that gets the ball to the pole.

**Wuss perk: the putting line.** Players on Wuss get a **Show line** button (or press **L**) when putting. It draws the curve the ball will actually roll from where you're aiming, bending with the slope, at the suggested power: yellow if it misses, blue when it drops. A blue ring shows where to aim and dotted blue shows the holing line until you're on it, and the line says how much power to use. The game works it out with the same physics the server uses, so following it sinks the putt (as long as the third click lands in the perfect zone). Switch it on or off at any time, not just while putting, with **L** or Menu → **Putting line (Wuss)**; the choice is remembered for next time.


### Sound clips

Recorded clips (in `public/sounds/`) play for these events. Each event plays one clip, picked at random when it has several, and a new clip cuts off one still playing.

- **The Devastator or the Double Devastator**, as it's struck: *devastate_brutal*
- **Hole in one:** *left_shoulder*
- **Into the water, or out of bounds** (into the woods from anywhere but the tee of a par 4 or 5): *punch_yo_mama*
- **A Leon Mode drive** (the worm burner off the tee of a par 4 or 5): *tbone*
- **A drive in the rough, the pine straw, the heather or the woods** (a tee shot on a par 4 or 5): *reckless_driving*
- **A drive of 300 yds or more** that stays in play, carry and roll: *whip*
- **Over the green** (it finishes past the back edge, off the green, on the line to the pin): *GL*
- **A bad shot** (off a tree; into a bunker, pine straw or heather; further from the pin than before; or a duff, a full swing that goes well under half as far as it should): *pos*, *loins*, *oof*, *hat_flew_off* or *top_came_off*
- **A good shot** (an approach or chip that stops on the green within about 7% of its distance of the pin, holed from off the green, or a putt of 20 ft or more holed): *attention_getter* or *near*
- **A putt left short** of the hole: *lack_of_respect*
- **A missed putt** (past the hole, from 30 ft or closer): *monkey_nuts*

Only the first of these that fits a shot plays. **Menu > Event sounds** turns the clips off or on for you (the game remembers the choice on that device); with them off, the Devastator still gets its old synthesized boom and the other sound effects stay.
### Three putters

| Putter | 100% rolls (flat green) | Best for |
|---|---|---|
| Short putter | 20 ft | tap-ins and short putts, with fine control (2 ft per tick on the meter) |
| Mid putter | 50 ft | most putts (5 ft per tick) |
| Long putter | 100 ft | lag putts from across the green (10 ft per tick, like Links 386's putting marks) |

Power is a share of that distance, so 50% with the mid putter rolls about 25 feet on flat ground. On the green the game picks the shortest putter that comfortably reaches; use **+ / −** (or ↑/↓) to switch. The gauge shows which one you have, for example "Mid · 50 ft". Uphill putts need more and downhill putts less, so read the grid and the slope arrow.

### Hole map close-up and target distance

On an approach, with the ball within 260 yds of the pin, the hole map closes in on the ball and the green (a box round both, at least 70 yds tall) instead of showing the whole hole. Clicking or dragging on it still aims at that exact spot. The view holds while the ball is in the air and changes when the next player's turn comes; tee shots and long holes show the whole hole as before. The close-up also shows the green's break: the green is tinted by height against the pin, in the same colours as the putting contour grid (blue below the hole, yellow to pink above). White arrows point downhill, longer where it's steeper, and full length at 3.5%. Flat spots, under 0.4%, get no arrow.

Moving the yellow target (clicking the view or the map, the arrow keys, Q / E, F) shows its distance on it, with what that leaves to the pin ("152 yds · 38 to pin"). The label stays while you drag on the map and fades a couple of seconds after the target stops.

### Difficulty is the host's

A game plays at one difficulty for everyone: the host's, chosen on the title screen when they create the game. Everyone who joins plays it, whatever they picked. The host can change it in the lobby (**Difficulty**, *everyone plays it*), which changes every player's; the other players see it in the lobby's settings line. Tournament rounds keep the tournament's rule: a fixed difficulty for all, or, when the tournament lets each player pick, each player's own.

### Removing a player

The host can take a player out: in the lobby with the **Remove** button beside their name, or during the round from **Menu > Remove a player...** (with a confirm). Mid-round the others carry on: the players are renumbered, whose turn it is and the honor order follow, and the last shot can no longer be taken back with a mulligan. A removed player's score goes with them; in a tournament round they're marked withdrawn. When nobody is left on that device, it goes back to the title screen with "The host removed you from that game", and its seat can't be rejoined or resumed. Each name on a shared device can be removed on its own. The host can't remove their own last player (that's what Leave is for), and nobody else can remove anyone.

## Putting it on GoDaddy (same routine as Family Game Night)

This app follows GoDaddy Node.js Hosting's rules: `package.json` at the top level, `build` and `start` scripts, and the port read from GoDaddy.

1. Create a GitHub repo (for example `lbrock3/just-tap-it-in`) and push this folder to it. `node_modules` is already excluded by `.gitignore`.
2. At **godaddy.com/hosting/nodejs**, click **Start for Free**, connect GitHub, and pick the repo and branch `main`. GoDaddy runs `npm install`, `npm run build` (which does nothing here) and `npm start`.
3. Open the preview link and test on two devices: create a game on one, join on the other, and play a hole.
4. Publish it. That uses the Web Hosting plan you already have for Family Game Night. Then connect the domain you bought for the game in the app's **Settings**.

After that, every `git push` redeploys.

**If some players can't hear each other on voice** (rare; it happens on strict school or office networks), add a TURN relay under the app's **Secrets / environment variables**: `TURN_URL`, `TURN_USER` and `TURN_PASS`. These are the same settings your Family Game Night app uses, so you can reuse the values.

**Keeping tournament leaderboards between deploys:** leaderboards are saved in a file, `data/tournaments.json`, inside the app folder. If a new deploy from GitHub replaces the app folder, add an environment variable `DATA_DIR` pointing to a folder outside it (for example your home folder's `jtii-data`), so the leaderboards survive updates. A round that's in progress when the app restarts can't be finished and shows as DNF. The `data/` folder is in `.gitignore`, so test leaderboards never go to GitHub.

Check **Logs** if something goes wrong: the start-up line reads `Just Tap It In listening on port ... (N courses)`.

## Courses

Courses are JSON files in `courses/`. Every file there appears in the course menu automatically, so adding a course means dropping in the file and pushing. A course with `"hidden": true` is left out of the menu but still works for old tournaments and the tests. **Pinecrest Hollow**, an original 9-hole course built from simple shapes, is hidden that way:

```json
{
  "name": "Loblolly", "par": 4, "width": 150, "length": 450,
  "tee": [75, 15],
  "fairway": [{"path": [[75, 45], [70, 200], [90, 372]], "width": 36}],
  "green": {"center": [92, 405], "rx": 15, "ry": 19, "angle": 8, "slope": [0.0, 0.02]},
  "bunkers": [{"center": [52, 232], "rx": 9, "ry": 6, "angle": -20}],
  "water": [{"center": [116, 250], "rx": 16, "ry": 62}],
  "elevation": {"tee": 2, "green": 6, "hills": [[112, 160, 40, 3]]}
}
```

All units are yards. `x` runs across the hole and `y` runs from the tee toward the green.

### Building a real course (Augusta, your home course, ...)

`courses/augusta_national.json` was built this way. You need two files for the course's area:

1. **Layout from OpenStreetMap:** the holes (`golf=hole` lines with `ref` and `par`), fairways, greens, tees, bunkers, water, creeks, woods and trees. Either a GeoJSON export from overpass-turbo.eu or raw Overpass/OSM JSON works.
2. **Elevation from USGS 3DEP:** a 1-metre GeoTIFF. The easiest way is the 3DEP ImageServer "exportImage" with a box in UTM metres, for example `https://elevation.nationalmap.gov/arcgis/rest/services/3DEPElevation/ImageServer/exportImage?bbox=XMIN,YMIN,XMAX,YMAX&bboxSR=32617&imageSR=32617&size=W,H&format=tiff&pixelType=F32&f=image` (Georgia is UTM zone 17).

Then run:

```
python3 tools/import_course.py --geojson layout.json --dem elevation.tif --utm-zone 17 --name "My Course" --out courses/my_course.json
```

(needs `pip install numpy tifffile scipy`)

The importer:
- keeps each hole's real name, par and **yardage measured along the hole**, so doglegs aren't shortened
- uses the mapped **pin** position plus three more spread over each green
- stores each hole's **dogleg corners**, so the drive on a par 4 or 5 aims down the fairway rather than at the flag through the trees (every other shot, and par-3 tee shots, start aimed at the pin)
- turns **creeks** mapped as lines into water
- **tames the greens:** lidar greens carry small bumps and steep edge banks, so each green is smoothed, and its tilt and contours are scaled down only as far as needed to make it puttable (about 2.5% typical slope). Add `--raw-greens` to skip this. Or keep each green's **real shape** (tiers, ridges, false fronts) and scale it to an average slope with `--green-mean 0.025` (`--green-smooth 1.5` keeps finer contours); `--pin-max-slope 0.03` cuts holes only on the flatter parts.
- when two holes share a number (a par-3 course next door), keeps the longer one

Use `--dem-bbox xmin,ymin,xmax,ymax` if your TIFF has no geographic tags.

**Real tree positions (optional):** add `--canopy naip.tif` with a 4-band USDA NAIP aerial photo of the same box (public domain; from the USGS `USGSNAIPPlus` ImageServer `exportImage` with `bandIds=0,1,2,3`). Trees are found from the photo's infrared band: lone trees and small clumps are placed where they really stand (big round crowns become oaks), woods are filled with pines on pine straw, and no random trees are added. For a darker or greener photo, add `--canopy-auto` (trees are judged against the photo's own fairways); `--canopy-oaks 0.85` makes the woods mostly hardwoods, and `--canopy-clear 3` keeps crowns a few yards off the mown grass with a clear lane off each tee.

**Bowden Golf Course (Macon, GA):** built the same way from OpenStreetMap, a 1.5-metre 3DEP tile and a NAIP aerial photo for the trees. OpenStreetMap is missing hole 12 and most hole lines start at the forward tees, so `tools/bowden_prep.py` first adds hole 12 (par 3) and moves each hole's start back to its back tee using the scorecard yardages. Then `tools/bowden_tees.py` slides each back tee along its hole line to the Blue-tee yardage of the 18Birdies hole maps, so the back tees play 6,447 yds, par 72, hole for hole. Trees and surroundings come from the NAIP photo with `tools/woodland_life.py --zone 17 --conifer pine --outside-course`: crowns that are dark in the near-infrared are loblolly pines, the rest oaks and maples, the neighbourhood houses you can see from the course are drawn (one with a belt of trees between it and the hole is left out, as it's hidden in real life), and the clubhouse comes from its OpenStreetMap outline.

**Woodland Country Club (Carmel, IN):** OpenStreetMap has all 18 holes. Built with `--utm-zone 16 --canopy naip.tif --canopy-auto --canopy-oaks 0.95 --canopy-clear 3`. It's a private club, so the same care as Augusta below applies. The clubhouse complex is drawn beside holes 1, 9, 17 and 18 (`tools/add_clubhouse_woodland.py`): the main clubhouse from its OpenStreetMap outline, the north building, the pool and deck and the parking lot traced from the aerial photo and checked against current satellite imagery, with cream walls, white trim, big windows and grey shingle roofs from photos of the club. It's scenery only (outside the playing areas), drawn by `public/js/scenery.js` in both graphics modes; any hole can carry a `scenery` list of buildings and ground patches the same way. Its trees and surroundings follow the aerial photo and 18Birdies' hole maps (`tools/woodland_life.py`). Every canopy tree is sorted by species from the NAIP near-infrared band, where conifers are dark and broadleaf crowns bright: the planted rows of Norway and blue spruce that line the property and split the fairways are spruces, dense cones skirted to the ground, and the rest are oaks and maples. About 280 neighbouring houses are found on the photo and drawn round the course, with hip roofs in their real roof colours, siding or brick walls and lawns. Two plant kinds came with it, available in the course builder too: **Spruce** and **Maple**. Spruces block a low punch shot almost to the ground. Houses are scenery only, so a ball passes through them.

**Woodland fixes from 18Birdies:** hole 10's pond right of the fairway up to the green, and the long bunker between the fairway and the water, traced from the aerial photo (`tools/woodland/hole10_pond.py`; the pond sits below its banks). Hole 11 plays from the black tee at 559 yds (`tools/woodland/hole11_black_tee.py`): its grid is extended 40 yds behind the old back tee with heights from the 3DEP tile, so that hole's grid now starts 40 yds before its OpenStreetMap hole frame (`ext_back` in the course file). The tee shot is cleared, and the lone tree left of the approach is gone.

**More Woodland fixes:** the tree beside the big oak on 1 is gone, leaving the oak alone. The bunkers left of the greens on 6 and 8 are **Links-style pot bunkers** (`tools/woodland/pot_bunkers.py`), sunk about 4 ft with a near-vertical stacked-sod grass face on the green side and a gentler slope out the back. The trees right of the 11th tee are cleared. The "house" left of the 14th green was the pond (dark in the winter aerial), so it's water now. The house right of the fairway on 17 shows from the tee, with the trees that hid it thinned. Most of the course's conifers are **small northern pines** (`tools/woodland/northern_pines.py`), a new tree kind (white, red and Scots pine): open whorls of flat needle tufts on a short trunk, a little shorter than the spruces. Only the spruces in planted rows stay spruces. Northern pine is in the course builder's plants too.

**Woodland from the club's drone flyover** (`tools/woodland_video.py`, run after `tools/add_clubhouse_woodland.py`): the club's hole-by-hole flyover video, placed with the aerial photo and 18Birdies' hole maps. **Hole 1's big oak**, the tree in the club's logo, now stands alone on open grass between the 1st fairway and the cart path about 100 yds short of the green, beside the little fairway bunker: a new tree kind, the **specimen oak**, with a short, massive, flared trunk and big limbs under a rounded dome far wider than it is tall (from Google Earth's 3D view of it). Its neighbour across the path and the tree right of the tee shot are single trees too. The specimen oak is in the course builder's plants as well. The winter aerial had read each of them as a clump of small conifers. The **white Adirondack chairs** on the hill in front of the clubhouse look out over the 9th and 18th greens: four under the big tree behind the 9th green, and four more at the foot of the big oak between the greens, on open lawn running down to the pond toward the 18th (placed from Google Earth's 3D view; the winter aerial had read that oak as a clump of small conifers). The clubhouse complex is traced from Google's satellite view and shaped from its 3D view and Street View (`tools/data/woodland_clubhouse.json`): the **clubhouse** with its big flat white roof and rooftop units inside a steep grey cedar-shingle mansard band, white walls and tall windows; the **octagonal pavilion** with a pointed roof at the course end; the **terrace** on the course side with its pergolas, two lawn-bowling courts, the round fire-pit patio and patio umbrellas; the **north building** behind the 9th green, white and two storeys under a cluster of big hipped grey shingle roofs round a flat roof, with a cupola and a pergola along its front; and the **practice putting green** between them. Scenery can now carry small props (the chairs), open structures on posts, gable roofs and raised pieces such as a cupola.

**Oak Mountain Golf Club (Carrollton, GA):** OpenStreetMap has no golf features here, so the course was traced from an Esri World Imagery aerial photo (1 m) on a USGS 3DEP 1.5 m DEM. The hole order and each hole's tee-to-green line follow the 18Birdies GPS hole maps. Greens, bunkers, fairways and the tree canopy were picked out of the photo, and the water comes from OpenStreetMap. Pars and Gold-tee yardages match the club's scorecard (par 72), except holes 7, 16 and 17, where the traced tees are hemmed in and play shorter (6,973 yds in all vs 7,102). Hole 5 plays west to east along its pond, as on 18Birdies, and 17 from the tee south of the houses (both had been traced from tees in the subdivision, behind houses); `tools/oak_mountain/hole5_pond.py` puts in the 5th's pond and the open grass beside it. Trees standing on open ground in front of the tees were cleared on every hole. The regular tees are the scorecard's Whites. Tee, dogleg and green positions are in `tools/oak_mountain/routing.py`. To change a hole, edit that file and run `python3 tools/oak_mountain/features.py` from a folder holding the photo, the masks and `map.osm`. Then run `tools/import_course.py --utm-zone 16 --canopy canopy.tif` on the GeoJSON it writes, followed by `add_tees.mjs courses/oak_mountain.json oak_mountain` and `clear_play_lines.mjs`. Its trees and buildings were then matched to the photo and the 18Birdies hole maps with `tools/course_life.py`: trees the tracing had put on roofs and streets are gone, green crowns are loblolly pines and the brown or bare ones oaks and other hardwoods, and the houses, clubhouse and pool around the course are drawn as scenery.

**Brickyard Golf Club (Macon, GA), formerly Riverside Golf & Country Club:** OpenStreetMap has only the course outline here, so it was traced the same way as Oak Mountain, from an Esri World Imagery photo (1 m) on a USGS 3DEP 1.5 m DEM, in UTM zone 17. The routing comes from the club's own course map and the 18Birdies hole maps. Greens, bunkers, fairways, ponds and trees were picked out of the photo. Pars and Black-tee yardages follow the club's 2024 scorecard (par 72), and the regular tees are the Golds. Where a traced tee couldn't move back without landing on a green, in the trees or at the clubhouse, the hole plays shorter: 1 (328 vs 412), 2, 4, 6 (469 vs 566), 11 and 18. That makes 6,777 yds in all vs 7,152. Tee and green positions are in `tools/brickyard/routing.py`, and `tools/brickyard/features.py` writes the GeoJSON for `tools/import_course.py --utm-zone 17 --canopy canopy.tif`. Then run `add_tees.mjs courses/brickyard.json brickyard` and `clear_play_lines.mjs`. Its trees and buildings were then matched to the photo and the 18Birdies hole maps with `tools/course_life.py`: trees the tracing had put on roofs and streets are gone, green crowns are loblolly pines and the brown or bare ones oaks and other hardwoods, and the houses, clubhouse and pool around the course are drawn as scenery. On the 14th, `tools/brickyard/hole14_clear.py` clears the trees in front of the tees, on the line to the green, and turns the pine straw under them to rough.

**Little Fishing Creek Golf Course (Milledgeville, GA):** a Gary Player design from 1981. OpenStreetMap has only the course outline here, so it was traced the same way as Brickyard: from an Esri World Imagery photo on a USGS 3DEP 1 m DEM, with trees from a 4-band USDA NAIP photo (`--canopy`), in UTM zone 17. Each hole's tee, corners and green come from the 18Birdies GPS hole maps, which were laid over the photo by matching their greens, ponds and buildings. Pars and Gold yardages follow the 18Birdies card (par 72, 6,718 yds). The White, Silver and Red tees come from the GolfPass scorecard, and the regular tees are the Whites. Tee and green positions are in `tools/little_fishing_creek/routing.py`. `tools/little_fishing_creek/features.py` writes the GeoJSON for `tools/import_course.py --utm-zone 17 --canopy naip.tif`. Then run `add_tee_sets.mjs courses/little_fishing_creek.json little_fishing_creek`, `clear_play_lines.mjs` and `tools/little_fishing_creek/clear_tees.py`, which clears the trees on and just in front of the tee boxes. Then `tools/course_life.py courses/little_fishing_creek.json course.geojson lfc_sat.png 17 286450 3664950` sorts the trees into pines and hardwoods (about half of them oaks and maples, as in the photos) and takes trees off roofs and drives. `tools/little_fishing_creek/buildings.py` adds the club's buildings, traced from the photo: the clubhouse and its pro shop wing, the cart barn, the maintenance sheds and the parking lot, on an open lawn with no woods drawn around them. It also adds OpenStreetMap's buildings in the industrial park south and east of the course (`osm_buildings.json`), as scenery within 150 yds of each hole.

**The Creek at Hard Labor Creek State Park (Social Circle, GA):** a Denis Griffiths design from 1968 in the state park. OpenStreetMap has only the course outline, so it was traced like Little Fishing Creek: from an Esri World Imagery photo (1 m) on a USGS 3DEP DEM (1.5 m), with trees from a 4-band USDA NAIP photo, in UTM zone 17. Each 18Birdies GPS hole map was turned and scaled to its card yardage and matched against the photo by correlating the open turf at every angle. The holes it placed were then checked by eye (the 12th's pond, the maintenance yard beside the 16th, the clubhouse at the 1st and 10th tees). Pars and Blue yardages follow the 18Birdies card (par 72, 6,612 yds). The White, Gold, Red and Juniors tees come from the Offcourse and GolfPass scorecards, and the regular tees are the Whites. Tee and green positions are in `tools/hard_labor_creek/routing.py`, and `tools/hard_labor_creek/features.py` writes the GeoJSON from `hlc_sat.png`, adding the three ponds hidden in tree shade by the 10th, 12th and 15th. Then run `tools/import_course.py --utm-zone 17 --canopy naip.tif`, `add_tee_sets.mjs courses/hard_labor_creek.json hard_labor_creek`, `clear_play_lines.mjs` and `tools/little_fishing_creek/clear_tees.py courses/hard_labor_creek.json`. Finally, `tools/course_life.py courses/hard_labor_creek.json tools/hard_labor_creek/course.geojson tools/hard_labor_creek/hlc_sat.png 17 257031 3728594` sorts the trees into pines, oaks and maples, and draws the clubhouse and maintenance buildings.

**Lake Jonesco Golf Course (Gray, GA):** the Jones County course on Highway 22, built as a WPA project in the 1930s (Ernie Schrock). OpenStreetMap has only the course outline, so it was traced like Hard Labor Creek: from an Esri World Imagery photo (1 m) on a USGS 3DEP DEM (1.5 m), in UTM zone 17. Each 18Birdies GPS hole map was turned and scaled to its card yardage and matched against the photo by correlating the open turf at every angle (hole 10 searched only along the highway, which it runs beside), then checked by eye, with some greens nudged onto the greens in the photo. The 5th and 9th greens' shapes come from the 18Birdies green views, fitted to the photo by the causeway on 5 and the clubhouse, cart barn and maintenance building on 9. `tools/lake_jonesco/build.sh` runs the whole build. Pars and Blue yardages follow the 18Birdies card (par 72, 6,506 yds). The White, Gold and Red tees come from the GolfPass scorecard, and the regular tees are the Whites. The USGS NAIP server was down, so the trees come from the Esri photo too: `tools/lake_jonesco/canopy_from_photo.py` makes a 4-band stand-in for `--canopy --canopy-auto`. Tee and green positions are in `tools/lake_jonesco/routing.py`, and `tools/lake_jonesco/features.py` writes the GeoJSON from `jonesco_sat.png` (photo origin 267870 E, 3657880 N; the DEM and canopy box is `267870,3655280,270470,3657880`). Then run `tools/import_course.py --utm-zone 17 --dem-bbox ... --canopy canopy.tif --canopy-bbox ... --canopy-auto`, `add_tee_sets.mjs courses/lake_jonesco.json lake_jonesco`, `clear_play_lines.mjs`, `tools/little_fishing_creek/clear_tees.py` and `tools/course_life.py courses/lake_jonesco.json tools/lake_jonesco/course.geojson tools/lake_jonesco/jonesco_sat.png 17 267870 3657880`.

**TPC Sawgrass (THE PLAYERS Stadium Course), Ponte Vedra Beach, FL:** holes, greens, tees, bunkers, fairways, lakes and the island green on 17 come from OpenStreetMap (the Valley course's holes are left out). The ground is the USGS 3DEP DEM at 2 m, and the trees come from a USDA NAIP photo (`--canopy naip.tif --canopy-auto --canopy-clear 3`), in UTM zone 17. The 12th's tee was moved 24 yds back along the hole so its TPC tee fits. The tee sets follow the club's scorecard: TPC (THE PLAYERS, 7,245), Blue, Blue/White, White, White/Green and Green. Each set plays within about 50 yds of its card total. Tees that would land in water are moved to the nearest dry spot on the line (this change to `add_tee_sets.mjs` applies to every course). `tools/osm_buildings.py courses/tpc_sawgrass.json osm.json dem.tif 17 <bbox>` draws OpenStreetMap's buildings within 160 yds of each hole: the clubhouse (cream stucco, red tile roof), the hospitality stands and the offices along the course. It works for any imported course. Most of the houses along the course aren't in OpenStreetMap, so they aren't drawn yet. `tools/tpc_sawgrass/palms.py` adds the sabal palms: lone trees near the tees, greens and lake banks become palms (about half of them), and the clumps the photos show are planted by the 3rd, 13th, 17th and 18th tees and behind the 6th, 13th, 16th and 17th greens. The palm is a new tree kind (`PALM = 10`) in both graphics modes, and in the course editor's Trees list. `tools/tpc_sawgrass/hole2_clear.py` clears the 2nd tee shot. It removes the 16 trees in front of the tee boxes, within 12 yds of the line toward the dogleg and short of where the fairway starts, about 200 yds out. The bare pine straw there becomes rough. The trees lining the left of the fairway beyond that stay.

**Royal Portrush (Dunluce Links), County Antrim, Northern Ireland:** the holes, greens, tees, bunkers and fairways come from OpenStreetMap (the Valley Links holes, which share the same numbers, are left out by name; 13, 16 and 17 were mapped from green to tee and are turned round). The ground is the OSNI 2010 1 m lidar DTM where it reaches, which is holes 1, 18 and part of 2, blended over 40 m into the OSNI 10 m DTM for the rest (smoothed, so those holes have the course's big slopes but not every small dune hollow). `tools/royal_portrush/merge_dem.py` builds that as a 1 m UTM 29N GeoTIFF, and `tools/royal_portrush/prep_osm.py` explains the rest of the build. The tee sets are the 2025 Open card for the Championship tees (par 71, 7,381 yds; the 11th is a par 4, as at the Open) and the club's Blue, White, Green and Black (forward) tees. The 4th, 7th and 14th Championship tees were moved back along the hole to their Open yardages. It's a treeless links, so the course file sets `links: true`: beyond the holes the game draws open dunes in marram grass instead of woods, in both graphics modes and on the hole map. The Blue tees match the 18Birdies card hole for hole. `tools/royal_portrush/life.py` adds the surroundings: the sea, the beach and nearly 800 buildings from OpenStreetMap. `tools/royal_portrush/realism.py` makes the course look more like photographs of the Dunluce Links. It changes four things.
- **Turf colours:** a links course (`links: true`) uses paler, yellower fescue colours in both graphics modes and on the hole map. Steep cliff and dune faces show bare earth and dark rock.
- **Heather:** a new **Heather** surface (terrain 9, in the builder's paint list and its Stamp shape surfaces) replaces the rough more than about 5 yds from the playing areas, with a ragged edge. The first cut of rough nearest the playing areas stays. Heather is waist-high heather and fescue: the ball comes out short and wild (42% shorter, little spin) and stops where it lands. The enhanced graphics draw it 3 to 5 ft tall, in clumps with gaps between them. Each clump has olive stems in the shade at the bottom, streaky lit blades above them and pale seed heads at the tips, with patches of greener grass and flowering heather mixed in. Close up, the tops are wispy blades and seed stalks. The grass is parted around the ball so you can see your lie. The open dunes beyond the holes are drawn the same way.
- **Where the heather is:** `tools/royal_portrush/heather_18birdies.py` redraws it from the 18Birdies hole maps, which show Google's aerial photo of each hole.
  - **Lining up:** each screenshot is placed on the game's hole from its tee and green markers. The 2nd and 7th have one end off-screen, so those come from the aim circles and the yardages printed between them. Each hole is then turned, scaled and shifted until the photo's fairways and greens line up with the game's.
  - **Heather or mown rough:** rough the photo shows as brown, unmown grass becomes heather, and rough it shows as green becomes mown rough. The brown-or-green test uses green minus red, which ignores the app's blue tint over the sea, with each hole's threshold set from its own fairways and deep rough. A strip of mown rough at least 1.5 yds wide stays beside every playing surface.
  - **Coverage:** the photos cover about 50 to 80% of each hole's rough, and the rest keeps the earlier distance-based heather. There's now about 15% less heather than before, about 776,000 sq yd in all.
- **Bunkers:** `tools/royal_portrush/links_bunkers.py` carves them the way Harry Colt built links bunkers. The Dunluce has about 60, the fewest on the Open rota. They are sand-faced, irregular and natural-edged, cut into slopes and dunes, and not the stacked-sod revetted pots of Muirfield or Lytham. The import had only painted sand on the smoothed elevation data, leaving a median depth of 6 in.
  - **Shape:** each bunker now has a floor about 1.4 yds below its rim for a small pot (under 40 sq yd), 1.1 for a mid-sized one and 0.8 for a big one. The face on the green side is steep, with the sand flashed up it and a low lip above, and the side you come in from slopes gently. The ground around the way in falls a few inches into the bunker, so it gathers balls.
  - **Lip:** wispy fescue (heather) grows on the lip above the face.
  - **Playing out:** a sand wedge explodes out. A chip or a low shot from close to the face can catch the face and stay in.
- **The 16th, Calamity Corner:** the slope off the right of the hole becomes a ragged cliff, about 13 yds high, down into the chasm.
- **The 2nd:** a post-and-wire boundary fence runs behind the green. It's scenery only and doesn't affect play.
- **Sea:** where neither elevation model has ground. Each hole carries a coarse map of the sea and beach for 400 yds around it (`hole.sea`), so the views and the hole map show the sea beside holes 4–11 and 15–17.
- **Beach:** low rough within 60 m of the sea (White Rocks) is sand.
- **Buildings:** the clubhouse is drawn with white walls and a red tiled roof, and Dunluce Lodge and the Rathmore clubhouse are drawn too. Portrush's houses are white render with slate roofs, and the static caravans of the parks beside holes 1, 2 and 18 are drawn as well. These are scenery only: balls pass through.

The Open's temporary grandstands aren't included.

**Augusta National greens:** rebuilt with `--green-mean 0.045 --green-smooth 1.5 --pin-max-slope 0.03`: each green keeps its real lidar shape (tiers, ridges, false fronts) at full strength, and only the steepest few are softened a little (to no less than about 75%). The 16th's diagonal ridge, for example, is 6-8% between a flatter lower front-left tier and the upper back-right, as measured. On Tournament-speed greens (stimp 14) a ball won't stop on the steep parts, as at the Masters. Holes are cut only on spots under 3%.

**Augusta checked against masters.com** (December 2026): the hole yardages now match the club's own course guide, which has 1 at 445, 2 at 585 and 17 at 450 (`tools/augusta_tees.mjs`; total 7,565), and the bunkers, water and bridges on every hole agree with its hole descriptions. A new tree kind, the red **Japanese maple** (also in the course builder), stands left of the 12th green above the back-left bunker.

**Augusta's "second cut":** Augusta National has no deep rough. The club calls its rough the "second cut": overseeded perennial ryegrass mown at 1 3/8 in, an inch longer than the 3/8 in fairways. For comparison, Winged Foot's rough for the 2020 U.S. Open was 3 1/2 in, and 5 in in its secondary rough. The course file sets `"rough": "second_cut"`, so on Augusta the rough plays as a mild lie. The HUD calls it "Second cut".
- **Distance and spin:** about 4% shorter, with 82% of the spin (a small flyer that runs out on the green), a slightly higher launch and half the scatter of normal rough. Normal rough is 14% shorter with 75% of the spin.
- **Landing:** it is firmer than ordinary rough, so a ball that lands there bounces and rolls a little more.
- **What stays the same:** pine straw under the trees, bunkers and every other course are unchanged. `lieFor()` and `lieName()` in `shared/physics.js` hold it, and any course can opt in the same way.

**Augusta's 12th azaleas** (`tools/augusta_12_azaleas.py`, run after `tools/augusta_life.py`): from photos of Golden Bell, the azaleas behind the 12th green are a deep, unbroken bank several plants deep (magenta, pink, coral and white), from behind the back bunkers along to the right toward the 13th tee, with the tall pines standing out of it, plus a mound of them left of the green by the end of the Hogan Bridge.

**Augusta National from 18Birdies:** the back tees play the 18Birdies Masters yardages, with 5, 11, 13 and 15 at their current lengths after the 2019-2023 changes (495, 520, 545, 550): 7,565 yds, par 72 (`tools/augusta_tees.mjs`: a mapped tee box at the right distance where there is one, otherwise a box laid on the hole's line). Each green's slopes were checked against 18Birdies' green maps: the lidar already agreed closely on almost every green, and `tools/augusta_greens.py` reshapes the broad tilt of every green to the map (so the high and low sides and the main breaks are where 18Birdies shows them, most clearly on 10 and 12) while keeping the lidar's finer contours, then moves any hole location that ended up on a slope over 3%. Run `tools/clear_play_lines.mjs` after either.

**Green slopes checked against 18Birdies (all courses):** every green's broad tilt was compared with its 18Birdies green map. Woodland's greens already matched on all but 11, and Bowden's on all but 5, 6, 11, 12, 14 and 15. Oak Mountain and Brickyard, traced from photos on coarser elevation data, were further off: several greens tilted the wrong way (Oak Mountain 2 and 5, Brickyard 5, 7, 12 and 17). Those greens (Oak Mountain 1, 2, 3, 5, 7, 10, 12, 15, 16, 17; Brickyard 4, 5, 7, 10, 12, 15, 17; Woodland 11; Bowden 5, 6, 11, 12, 14, 15) were reshaped to their maps with `tools/match_greens.py course.json out.json THUMBS [holes]`, which keeps the finer contours and re-cuts any hole location left on a slope over 3%.

**Oak Mountain and Brickyard green outlines:** all 36 greens were redrawn from the shapes of their 18Birdies green maps (the traced outlines were rounder than the real greens; Brickyard 17's peanut, for one, is now a peanut). The maps carry no scale, so each green keeps its traced size and position. `tools/match_green_shapes.py course.json out.json THUMBS` lays the new outline and a 1.5 yd collar, turns the leftover old green back into fairway or rough, carries the old green's tilt over the new shape and blends it into the ground round it; `tools/match_greens.py` then gives every green its slopes from the map and re-cuts the holes.

**Checked against the 18Birdies screenshots:** every hole of every course was laid over its 18Birdies satellite screen to compare hole lines, trees, buildings and bunkers. Oak Mountain 2, 3, 4, 15 and 16 had been traced straight across the woods or past houses where the real holes dogleg round them (16 also from the wrong tee, playing 316 yds instead of about 400); their lines in `tools/oak_mountain/routing.py` now follow the real fairways. Brickyard 6's Black tee now stands where the 18Birdies screen puts it, behind hole 5's green, so the hole plays 538 yds (it was 469). Both courses were rebuilt from their routing with the same steps as before (features, import, regular tees, `course_life.py`, `match_green_shapes.py`, `match_greens.py`, `clear_play_lines.mjs`). Every bunker in the game matched one on the screens; a few bunkers on the screens of the two traced courses aren't in the game, as their source photo doesn't show them clearly enough to place them.

**Cart paths:** a new surface, **Cart path** (concrete: a big bounce and a long run). A ball that stops on a path gets free relief: it's dropped at the nearest spot off the path, no nearer the hole ("Off the cart path: free drop"). Woodland, Bowden and Augusta have their paths from OpenStreetMap (`tools/add_cart_paths.py course.json layout.json paths.json`, about 2.6 yds wide, laid over rough, pine straw and fairway, never greens, tees, bunkers or water). Oak Mountain and Brickyard have none mapped, and their paths can't be told apart from the streets and drives on the photo, so they have no paths yet. The course builder can paint Cart path like any other surface.

**Augusta National's grounds** (`tools/augusta_life.py`, from OpenStreetMap buildings and bridges, a USDA NAIP photo and the 3DEP DEM): the Clubhouse, Butler Cabin, the Eisenhower Cabin, the pro shop, the members' cabins and the other club buildings are drawn from their mapped outlines in the club's white with dark green shutters and their roofs' colours from the photo, with the lawns between them and the course open (the Clubhouse stands up the hill behind the 18th green, beside the 1st tee and left of the 9th green). The three stone footbridges over Rae's Creek are drawn as fieldstone bridges with humped turf decks, low stone curbs and their arches: Hogan (two arches, to the 12th green), Nelson (three, to the 13th tee) and Sarazen (one, by the 15th green). Trees stand where the photo shows crowns, on pine straw under the woods; the darker two-thirds in the near-infrared are loblolly pines and the rest hardwoods, oaks and, at the edge of the woods, dogwoods (most on 2 and 11). Azaleas line the woods on the left of 13 along the creek and bloom behind the 10th, 11th, 12th, 13th, 14th and 16th greens; no aerial photo shows them in flower, so they follow the well-known beds rather than mapped plants. The water (Rae's Creek on 11, 12 and 13, its branch along 13, the ponds on 11, 15 and 16) was checked against the photo and is where it really is. Run `tools/clear_play_lines.mjs` after it.

**Greens show their break:** greens are shaded as if their slopes were twelve times steeper (fringes four times), so rises, swales and tilt are visible from the putting view and on the hole map.

**Augusta National:** the course is a real, trademarked club. Keep `courses/augusta_national.json` out of a public GitHub repo (use a private repo for deploying), and don't advertise it on a public site. The data comes from OpenStreetMap contributors (ODbL) and USGS 3DEP (public domain).

## Project layout

```
server.js            web server + game rooms (Socket.IO)
server/game.js       rules: turns, honors, penalties, scoring
shared/course.js     course generation (same code in browser and server)
shared/settings.js     wind levels, green speeds and mulligan rules the host can pick
server/tournaments.js  tournaments: codes, saved cards and leaderboards (data/tournaments.json)
shared/physics.js    ball flight (drag, lift, spin), bounce, roll, putting, clubs
tools/fit_aero.mjs   fits the flight model to TrackMan tour averages
devtests/physics_lab.mjs  prints every club's numbers, landing, wind, lies
public/index.html    page, menus and lobby
public/js/main.js    game screen, swing meter, panel, map, scorecard
public/js/render.js  3D ray-caster and tree sprites
public/js/audio.js   synthesized sound effects
public/js/voice.js   voice chat (WebRTC, device to device)
public/js/render_plus.js  the enhanced 3D view (lighting, shadows, haze, shaded trees)
public/js/chatwin.js the movable, resizable chat window
public/fonts/        Inter and Space Grotesk (SIL Open Font License), bundled so no outside downloads
shared/puttline.js   Wuss-mode putting line
courses/             course files
tools/               real-course importer (Python)
```

## License

MIT. Imported course data credits OpenStreetMap contributors (ODbL) and USGS 3DEP (public domain).

**Hole flyover:** before anyone tees off on a hole, the camera flies the hole under its title banner. It starts above and behind the tee, follows the line of play round any doglegs, climbs over the middle of the hole and comes down on the green.
- **Stills:** the 3D view takes too long to draw for live motion, so the game first draws 6 to 14 stills along the flight (about 0.1 s each, while the opening view sits under the banner). They're drawn at 3/4 of the screen's size and about 20% wider than the screen, and each one keeps its depth.
- **Smooth playback:** every screen frame, the two stills either side of the camera are rebuilt as points in 3D and redrawn from the camera's true position in between. The camera's path is a smooth curve through the stills' positions, heights and headings. So the ground, trees and greens move past with real parallax at the screen's full frame rate, with no zooming or cross-fading.
- **Timing:** a par 4 takes about 7 to 9 seconds.
- **Skipping:** any key, click or tap skips it, a shot being played ends it, and the Menu switch "Hole flyover before teeing off" turns it off.
- **Replaying:** Menu > "Replay this hole's flyover" plays it again at any point on the hole you're on, under the hole's banner. It's greyed out while a shot, its result banner or the mulligan question is showing, or mid-swing.

**Power guide:** a cyan mark (with a dot just outside the ring) shows the power a perfect swing needs with the club and aim you have: the ball comes to rest at the aimer, wherever it's pointed, at the pin or not, with wind, slope, roll and the shot shape included. The aimer is the spot you picked on the map or green. If you haven't picked one, it's the pin's distance along your aim, or the club's full reach when the pin is farther. For a putt, the ball rolls about a foot past the aimed spot. When the club can't get as far as the aimer, the mark sits at full power. Turn it off in the Menu.

**Swing style:** pick *Hold and release (Links 386)* or *Three clicks* on the start screen (or in the Menu during a game). The choice is remembered on that device.

**Aiming pole limit:** clicking or dragging on the hole map (or the green) never puts the aiming pole farther than the selected club can go: a full shot's distance, a full chip, or the putter's reach on this green. Changing club or shot type pulls the pole back in if needed.

**Skins game:** in the lobby, set **Scoring** to *Skins*. Each hole is worth a skin; the one player with the lowest score on the hole wins it, and a tied hole carries its skin over, so the next hole is worth more. The scorecard adds a Skins row (the winner's colour with the number of skins won, or an arrow for a carry) and lists everyone's skins; skins still tied after the last hole go unclaimed. Tournament rounds are always stroke play.

**Tee sets:** the lobby's **Tees** menu lists the course's own sets with their lengths, longest first, and every hole plays from the chosen set (the hole card shows its yardage). From the scorecards (`tools/data/tee_sets.json`, placed with `tools/add_tee_sets.mjs`):
- **Woodland:** Black 7,130, Blue 6,232, White 5,826, Green 5,194 (card 7,214 / 6,319 / 5,834 / 5,189). Holes 8, 14, 15 and 17 were extended behind their old back tees (`tools/woodland/extend_back.py`) for the Black tees. Hole 4's Black and Blue tees would stand behind a house on the hole's line, so they play from the mapped back tee (488 vs 561). Hole 15's Black tee is the angled tee box behind and right of the Blue strip on the aerial photo (444 vs 457).
- **Bowden:** Blue 6,447 (the tees where the 18Birdies hole maps put them), White 5,990, Black 5,418, Red 4,756.
- **Brickyard:** Black 6,846, White 6,306, Green 6,170, Blue 5,873, Red 4,761. Black is the traced back tee, short of the card's 7,152 where it's hemmed in (see above). The forward sets are at their card yardages except where they'd be behind the Black tee (1, for one).
- **Oak Mountain:** Gold 6,973, Blue 6,558, White 6,219, Black 5,704, Green 5,367, Red 5,164.
- **Augusta National:** its member tees aren't published, so it keeps the Masters tees and the members' tees.

Each forward tee sits on a mapped tee box in line with the hole when one is within 5 yds of the card, and otherwise on the hole's line, with a small levelled box laid there (never on a green, bunker or water) and any trees on it cleared. The course builder keeps every set when a tee moves (sets that shared the tee move with it) and re-measures their yardages.

**Match play:** set **Scoring** to *Match play*. Each hole goes to the lower score, and equal scores halve it. With **two players** it's a singles match; with **four**, a four-ball match, the first two players against the last two, each side's better score counting on every hole (the lobby shows the sides). The match ends as soon as one side is more holes up than there are holes left (say, 3 & 2), and the round finishes there; otherwise it runs to the last hole for a win by so many up or a halved match. With **three, five or more** players, everyone plays a match against everyone else over the whole round: a point for each match won and half for a halved one. The hole card shows the match (Leon 2 up thru 5, dormie when it applies) and the scorecard adds a Match row, after each hole how many up and in whose colour, or AS when all square, with the result under it. Tournament rounds are always stroke play.

**Caching:** GoDaddy's Cloudflare front makes browsers keep `.js` and `.css` files for a month. So the server serves every script and the style sheet under `/v/<build>/...` (the build id is a hash of the code, and an import map in the page routes `/js/...` and `/shared/...` imports there). Each release gets new addresses and browsers load it straight away; only the page itself is never cached.

**Phones and iPads:** the menus sit outside the game picture, so on a narrow screen they fill it and scroll. In portrait the game shows a "turn sideways" hint. On touch screens the hints name the gauge instead of keys, the canvas blocks page zoom/scroll and the iOS long-press menu so a held swing isn't interrupted, and a cancelled touch counts as letting go.

**iPhone landscape:** Safari's toolbars cover part of the window that `100vh` reports, which cut off the top and bottom of the game. The stage is now sized from the height you can actually see (`visualViewport`), and kept clear of the notch with the safe-area insets. For no toolbars at all, use Safari's Share > **Add to Home Screen** and open the game from its icon.

**Kept out of search engines:** every response carries `X-Robots-Tag: noindex, nofollow, noarchive`, the page has the same robots meta tag, and `/robots.txt` lets crawlers in so they can see that and drop the site. (Don't add `Disallow` there: a crawler that can't fetch a page never sees its noindex.)

## Checking a course for problems

`node devtests/course_audit.mjs [courses/x.json ...]` checks every hole: tee on a tee box, pins on the green, aim corners at least 150 yds from the tee, no trees standing on fairways, greens, tees, bunkers or water, no trunk right in front of the tee, and straight tee shots (with the game's own ball physics) that aren't stopped by a tree in the tee chute or, on par 3s, anywhere on the way to the pin. `node tools/clear_play_lines.mjs courses/x.json [--dry]` fixes what it finds by removing those trees (azaleas stay) and those corners. Run both after importing a course. The game also aims drives only at corners at least 150 yds out.

## Course builder

Modelled on the Arnold Palmer Course Designer in Links 2001. **Course builder** on the start screen asks for the builder password (only its hash is in the code; set an environment variable `BUILDER_PASSWORD` on the host to change it). Pick a course and a hole, then use the five tabs (a **How to use the editor** box at the top walks a new user through them):

- **Hole:** name and par; **Move tee**; **Pins** (click the green to add, a flag to remove; 1 to 8); **Aim corners** (dogleg points that set the yardage and where drives aim); **Game cam here** (the game's own view from any spot). **Add a blank hole** (par 3, 4 or 5, with a starter tee, fairway and green), **Play earlier / later** to reorder, **Delete hole**.
- **Tees** (on the Hole tab): pick one of the course's tee sets; every set's tee shows on the map in its colour (the chosen one larger, with its initial) and their yardages are listed. **Move tee** puts the chosen set's tee where you click (moving the first set, the hole's own tee, carries any set that shared it). **Lay tee box** lays a levelled tee box there, facing down the hole and sized with the brush slider, clears the trees on it and puts the chosen set's tee on it. **New tee set** adds a set to the whole course (each hole's tee starts on the shortest set's, to be moved), **Rename** and **Delete set** change the sets. Saved courses keep every set, with yardages re-measured, and the lobby lists them.
- **Terrain:** pick fairway, rough, green, fringe, bunker, water, tee box or pine straw, then paint with the **Brush** or outline an area with **Shape fill** (click around it, then click the first point or double-click). Painting a playing surface clears the trees under it (a checkbox turns that off).
- **Elevation:** **Raise**, **Lower**, **Smooth**, **Flatten** (levels to the height where the stroke starts). Hold the button to keep working one spot. **Elevation map** switches the picture to a height map with 1 ft contour lines (bold every 5 ft) and the surfaces outlined.
- **Trees:** pine, oak, dogwood, **azalea**, spruce, maple, specimen oak, Japanese maple or northern pine, small/medium/large. **Pick** a tree to select it (its type and size show under the buttons): click a tree type to change it, **Smaller / Bigger**, **Delete tree** (or the Delete key), or drag it somewhere else. **Change type** brushes the chosen type over many trees at once, keeping their sizes. **Plant one**, **Plant a group** (brush; strength sets how close together), **Remove** (click or brush). Every tree is editable, including the ones a course grew on its own. Hovering over a tree shows its type and height under the map.
- **Buildings:** House, 2-storey house, Big house, Shed / garage, Halfway house, Pavilion (open, on posts), Adirondack **Chairs** and a patio **Umbrella**. **Place** puts the chosen one where you click (Q / E turn it first), inside the hole or round it, and clears any trees standing in it. **Select** picks any building on the hole, including the ones a course came with such as Woodland's houses and clubhouse: drag to move it, **Turn**, **Smaller / Bigger**, storeys, roof (hip, gable, flat), siding or brick, wall and roof colours, number of chairs, **Delete**. Buildings are scenery only: a ball passes through them.

- **From a photo** (its own **From photo** tab): pick a picture (on a phone, take one) and say what it shows. The editor shrinks it and cuts it out of its background: a flood fill in from the picture's edges through colours close to the edge's usual colour, with a **Background tolerance** slider, so a trunk or post standing on the bottom edge stays. It keeps the biggest piece, with any holes filled, and shows the cut-out to check. **Make it** then turns it into:
  - **Tree or bush / sign, statue or other object:** the cut-out itself, planted where you click at the height you set, and drawn standing in the course like the game's own trees, in both graphics modes. It plays like a tree: a ball that hits it drops. Its picture (a small PNG, at most 160 px) is stored in the course file (`images`; a hole's tree entry is `[x, y, height, radius, 9, id]`).
  - **House or building / Clubhouse:** a 3D building in the photo's colours (roof from the top of the outline, walls from the lower half, skipping dark windows), with a flat or pitched roof and 1 to 3 storeys read from its proportions, at the size you set. Place it like any building; Select changes it after.
  - **Bunker, pond or other shape:** from an aerial view or map screenshot, the outline becomes a stamp. Click to paint it in the chosen surface (bunker, water, green, fairway, tee box, pine straw or rough) at the size you set; Q / E turn it. Bunkers sit a little below the grass, water lies level below its banks, and trees under a playing surface are cleared.
  - **Fence or wall:** a rail fence, picket fence, chain-link fence or stone wall in the photo's colour, along the line you click (double-click or Enter to finish). Fences can be selected, moved, turned, resized, recoloured and deleted like buildings.

Brush size and strength sliders appear for brush tools. The bar under the map shows the surface, the height against the tee in feet, the slope and the distance from the tee. **Undo / Redo** (Ctrl+Z / Ctrl+Y) cover the last 30 strokes, including hole adds, deletes and moves. Mouse wheel or **+ / −** zoom, **Pan** or right-drag moves, **Green** and **Whole hole** jump.

**Save as a copy** writes a new course (`user-...json`) in `DATA_DIR/courses` (next to the tournament leaderboards, so deploys don't remove it); the original is never changed. Edited holes are saved with the same compressed height and terrain grids the course importer writes; the green's outline is worked out from the painted green around pin 1. A copy can be reopened and updated with **Save changes**, or deleted (not while a tournament uses it; a copy a tournament uses also can't change its number of holes). Copies show in every course menu marked "custom". **Download course file** saves the copy as last saved, so someone else's edits (a member who knows a course first hand, say) can be sent back and merged into the real course file.
