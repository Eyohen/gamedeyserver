// Adds demo venues so every landing-page location + sport search returns a result.
// Only fills gaps: a venue is added only for sports no visible facility in that
// city offers. Never edits or deletes real facilities. Safe to re-run.
// Usage: npm run db:seed-demo
require('dotenv').config();
const crypto = require('crypto');
const { Op } = require('sequelize');
const { sequelize, User, Facility, Sport } = require('../models');

// The demo owner is identified by this fixed ID, never by email: anyone can register
// an email, but registration cannot choose an ID. If someone else holds the email,
// the create below fails on the unique constraint and nothing is saved.
const DEMO_OWNER_ID = 'de300000-0000-4000-8000-000000000001';
const DEMO_OWNER_EMAIL = 'demo-facilities@gamedey.invalid'; // reserved domain, receives no mail

// Keep in step with the location options on the landing page
const CITIES = [
  { city: 'Lagos', state: 'Lagos', area: 'Victoria Island' },
  { city: 'Abuja', state: 'FCT', area: 'Wuse 2' },
  { city: 'Uyo', state: 'Akwa Ibom', area: 'Ewet Housing Estate' },
  { city: 'Port Harcourt', state: 'Rivers', area: 'GRA Phase 2' }
];

const VENUE_TYPES = [
  { suffix: 'Sports Arena', categories: ['team'], pricePerHour: 15000 },
  { suffix: 'Racquet Club', categories: ['racquet'], pricePerHour: 8000 },
  { suffix: 'Fitness & Aquatics Centre', categories: null, pricePerHour: 10000 } // everything else
];

const venueTypeFor = sport =>
  VENUE_TYPES.find(type => !type.categories || type.categories.includes(sport.category));

const OPERATING_HOURS = Object.fromEntries(
  [0, 1, 2, 3, 4, 5, 6].map(day => [day, { open: 7, close: 21 }])
);

// Sports already offered by a publicly visible facility in this city
async function coveredSportIds(city, transaction) {
  const facilities = await Facility.findAll({
    where: {
      status: 'active',
      verificationStatus: 'verified',
      [Op.and]: city.split(' ').map(word => ({ address: { [Op.iLike]: `%${word}%` } }))
    },
    include: [{ model: Sport, as: 'Sports', through: { attributes: [] } }],
    transaction
  });
  return new Set(facilities.flatMap(f => f.Sports.map(s => s.id)));
}

async function seed(transaction) {
  const sports = await Sport.findAll({ where: { status: 'active' }, transaction });
  if (!sports.length) throw new Error('No active sports found; add sports first.');

  let owner = await User.findByPk(DEMO_OWNER_ID, { transaction });

  for (const { city, state, area } of CITIES) {
    const covered = await coveredSportIds(city, transaction);
    const missing = sports.filter(sport => !covered.has(sport.id));

    for (const type of VENUE_TYPES) {
      const typeSports = missing.filter(sport => venueTypeFor(sport) === type);
      if (!typeSports.length) continue;

      // Random password that is never stored in plain text: nobody can log in as this owner
      owner = owner || await User.create({
        id: DEMO_OWNER_ID,
        firstName: 'Demo',
        lastName: 'Facilities',
        email: DEMO_OWNER_EMAIL,
        password: crypto.randomBytes(32).toString('hex'),
        status: 'inactive'
      }, { transaction });

      const name = `${city} ${type.suffix} (Demo)`;
      const [facility] = await Facility.findOrCreate({
        where: { ownerId: owner.id, name },
        defaults: {
          description: 'Demo listing for preview purposes. This is not a real venue.',
          address: `${area}, ${city}, ${state}, Nigeria`,
          location: { city, state, country: 'Nigeria' },
          amenities: ['Parking', 'Changing Rooms', 'Restrooms'],
          capacity: 30,
          pricePerHour: type.pricePerHour,
          operatingHours: OPERATING_HOURS,
          verificationStatus: 'verified',
          status: 'active'
        },
        transaction
      });
      await facility.addSports(typeSports, { transaction });
      console.log(`+ ${name}: ${typeSports.map(s => s.name).join(', ')}`);
    }
  }
}

sequelize.transaction(seed)
  .then(() => console.log('Demo facility seed done.'))
  .catch(error => {
    console.error('Seed failed, nothing was saved:', error.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
