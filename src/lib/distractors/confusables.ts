/** Hand-written sets of English glosses that are easy to mix up (sound-alike, near-meaning, same-family, opposites).
 *  One set per line. Verbs carry "to "; everything else is bare. Matching is on the lowercased head word. */
const RAW = `
atmosphere, ambience, mood, climate, aura, setting
experience, experiment, expertise, expedition, exposure
attitude, altitude, aptitude, latitude, gratitude
affect, effect, infect, effort, affair
to affect, to effect, to infect, to afflict, to inflict
desert, dessert, deserter, deserve, dessert
to adopt, to adapt, to adjust, to adore, to adopt
adoption, adaptation, adjustment, adoration
to accept, to except, to expect, to exempt, to excerpt
acceptance, exception, expectation, exemption
to advise, to devise, to revise, to supervise, to advertise
advice, device, revision, advance, advantage
to complement, to compliment, to implement, to supplement
complement, compliment, implement, supplement, compliance
principal, principle, prince, principality
stationary, stationery, station
to lose, to loosen, to lease, to lose
lose, loose, lost, loss
quiet, quite, quit, quote
weather, whether, feather, leather
to break, to brake, to bake
to buy, to bury, to bay
to rise, to raise, to arise, to arouse
to borrow, to lend, to loan, to lease, to rent, to owe
to teach, to learn, to study, to train, to coach, to tutor
to increase, to decrease, to enlarge, to reduce, to expand, to shrink
increase, decrease, increment, decline, growth
to arrive, to depart, to leave, to return, to reach
to enter, to exit, to escape, to ascend
to open, to close, to shut, to lock, to seal
to start, to finish, to stop, to begin, to end, to cease
to win, to lose, to beat, to defeat
victory, defeat, loss, conquest
to remember, to remind, to recall, to record, to memorize
to forget, to forgive, to forgo, to forbid
to ask, to answer, to reply, to respond, to inquire, to question
to say, to speak, to talk, to tell, to state, to mention
to see, to look, to watch, to view, to glance, to stare, to notice
to hear, to listen, to overhear, to heal, to hurt
to find, to seek, to search, to discover, to invent
to discover, to uncover, to recover, to cover, to disclose
to invent, to invest, to invite, to invade, to inspect, to inspire
inspection, inspiration, instruction, insistence, inspector
to decide, to divide, to decline, to decorate, to deduce, to decay
to prepare, to prefer, to prevent, to present, to preserve, to repair
preparation, preference, prevention, presentation, preservation, repair
to explain, to explore, to export, to expose, to express, to expand
explanation, exploration, exportation, exposure, expression, expansion
to compare, to compete, to complete, to compose, to compile
comparison, competition, completion, composition, compilation
to contact, to contract, to contrast, to contain, to continue, to contribute
contribution, contraction, contrast, contact, contract
to confirm, to conform, to confuse, to confess, to confront, to conserve
confirmation, conformity, confusion, confession, confrontation
to consider, to consult, to consume, to construct, to conduct, to conclude
consideration, consultation, consumption, construction, conclusion
to communicate, to commute, to commit, to commemorate, to compute
communication, commuter, commitment, commemoration, computation
to organize, to originate, to orient, to operate, to oppose, to order
organization, origin, orientation, operation, opposition
to relate, to relax, to release, to relieve, to rely, to remain
relation, relaxation, release, relief, reliance
to promise, to promote, to propose, to protest, to protect, to prohibit
promise, promotion, proposal, protest, protection, prohibition
to produce, to profit, to progress, to project, to prolong
production, profit, progress, project, prophet
to remove, to remain, to remark, to renew, to repeat
to repeat, to reply, to report, to represent, to request
to require, to acquire, to inquire, to retire
to receive, to perceive, to deceive, to conceive, to relieve
reception, perception, deception, conception, receipt
to hide, to hire, to hike, to hinder, to hold
to wear, to swear, to tear, to bear
to wander, to wonder, to wind, to wound
to smell, to smile, to smoke, to spell, to spill
to taste, to waste, to paste, to test
to pay, to pray, to play, to spray
to throw, to thaw, to throb
to pull, to push, to pour, to poll
to carry, to marry, to copy, to curry
to cut, to cure, to curve
to fix, to fit, to fill, to find, to fail
to fall, to fell, to fill, to feel, to fail
to touch, to teach, to tuck
to grow, to glow, to groan, to grin, to grab
to shine, to shun, to shrink
to join, to joke, to jolt, to jam
to gather, to bother, to blather
to gain, to grin, to guess, to gaze
to guess, to guard, to guide, to gauge
to lead, to leave, to lean, to leap, to learn, to leak
to mix, to mess, to mend, to match, to meet
to meet, to melt, to mean
to cheat, to cheer, to chat, to check
to check, to chew, to chase, to chill, to change
to change, to charge, to chain
to complain, to compare, to complete, to explain
complaint, compliant, compliment, complexion
apology, analogy, analysis, anthology, ecology
ability, agility, ambiguity, fertility, facility
possibility, responsibility, probability, portability
happiness, hardness, harshness, hopefulness
kindness, kinship, kingdom
sadness, saddle, sanity
quickly, quietly, quickness
slowly, slightly, lowly, loudly
carefully, carelessly, caring
silent, silence, violent, violence
beautiful, bountiful, dutiful, plentiful, powerful
useful, useless, usual, usually
helpful, helpless, hopeful, hopeless, harmful, harmless
famous, nervous, anxious, curious, serious, furious
dangerous, generous, enormous, marvelous, ridiculous
important, impatient, impossible, impressive, imperfect
different, difficult, diligent, indifferent
easy, busy, lazy, crazy, cozy, dizzy
high, tall, lofty, steep, towering
low, short, flat, shallow, humble
long, lengthy, extended, prolonged
short, brief, concise, abrupt, curt
hot, warm, heated, boiling, scorching, humid
cold, cool, chilly, freezing, icy
warm, worm, ward, warn, wary
heavy, hefty, healthy, heady
light, slight, sight, flight, fright, bright
bright, brilliant, brisk, brittle, bold
dark, dim, dull, gloomy, shady
new, fresh, novel, recent, modern
old, ancient, aged, elderly, stale, former
rich, wealthy, affluent, abundant, fertile, luxurious
poor, needy, humble, weak, shabby, scarce
strong, firm, sturdy, powerful, solid, tough
weak, week, weary, wicked, wreck
tired, tried, tiring, tiresome, retired
loud, noisy, lousy, lewd, lord
quiet, calm, still, silent, peaceful, tranquil, gentle
gentle, genuine, generous, genial, general
calm, claim, cram, clam
angry, hungry, anger, anguish
hungry, thirsty, hunger, hurry
glad, sad, mad, bad, glum
sad, sorrowful, gloomy, unhappy, miserable
happy, glad, cheerful, joyful, merry, pleased, content
brave, bravery, crave, grave, grace, brace
careful, cautious, prudent, wary, watchful, alert
foolish, silly, stupid, absurd, rash
clever, smart, wise, bright, sharp, shrewd, cunning
honest, honor, honey, hone, honesty
polite, polish, police, policy, politics
rude, crude, rule, ride, rode
thin, thick, thing, think, then
fat, flat, fate, fact, fast
soft, sort, soap, sofa, soil, solid
hard, heard, herd, harm, harsh
sharp, shape, share, shark, shop
dry, wet, damp, moist, parched
clean, clear, clean up, clever
dirty, dusty, dirt, direct
direct, direction, director, directory, correct
correct, collect, connect, corrupt, correspond
collect, connect, collide, collapse, college
true, truth, tree, trust, truly
false, fake, fall, fault, forged
real, reel, really, realm, realize
right, write, rite, ride, rigid
left, lift, loft, leaf
front, back, rear, fruit, frost
inside, outside, indoors, outdoors, interior, exterior
morning, mourning, evening
yesterday, today, tomorrow, tonight
town, tone, torn, tower, tomb
village, vintage, voyage, villager
country, county, countryside, courtesy
company, campaign, companion, compass
society, anxiety, variety
university, universe, unit, unity, uniform
department, apartment, appointment, development, equipment
meeting, melting, mating, mending, greeting
conference, confidence, confluence, conscience
discussion, disclosure, discretion, discount, discipline
opinion, onion, option, opening
reason, season, treason, raisin
history, mystery, hysteria, story
culture, cultivate, creature, cuisine
nature, nurture, natural, mature, nation
future, feature, fixture, furniture, fracture, fortune
past, paste, passed, pastry, pasture
present, presence, pleasant, peasant, prevent
presence, absence, essence, pressure
absence, absent, absorb, abstract
accident, incident, accidental, coincidence
danger, ranger, anger, stranger, hanger
safe, save, safety, saving, sane
trouble, double, tremble, rumble, bubble
problem, probable, probe
message, massage, mess, passage, package
letter, latter, ladder, litter, lettuce
sentence, sentiment, sequence, sense
picture, pasture, pitcher, puncture, capture
journey, journal, journalist
travel, trouble, trivial, trial
education, edition, location, vacation, vocation
information, formation, inflation, innovation
knowledge, college, acknowledge
wisdom, wizard, wise, freedom, kingdom
freedom, boredom, random, seldom
friend, fiend, friendly, friendship
family, familiar, famine, famous, fame
parent, apparent, patent, patient
patient, patience, patent, ancient, impatient
child, children, chill, childhood
husband, hunger, hustle
neighbor, neighborhood, nightmare
strange, stranger, strangle, stronger
guest, guess, guide, guard
customer, custom, costume, customs, customary
worker, wonder, wander, warrior, waiter
doctor, dentist, director, detective
nurse, purse, nursery, nourish, curse
driver, diver, drive, river
pilot, pivot, pillow, pillar, pirate
singer, finger, singe
writer, rider, righter
leader, reader, reaper
player, prayer, layer, plane
`
export const CONFUSABLE_GROUPS: string[][] = RAW.trim()
  .split('\n')
  .map((l) => [
    ...new Set(
      l
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean),
    ),
  ])
  .filter((g) => g.length >= 2)
