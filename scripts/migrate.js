// Adds any tables/columns the models expect but the database lacks.
// Additive only (never drops or alters existing columns), safe to re-run.
// Usage: npm run db:migrate
require('dotenv').config();
const { sequelize } = require('../models');

async function migrate() {
  const queryInterface = sequelize.getQueryInterface();
  const existingTables = (await queryInterface.showAllTables()).map(t => t.tableName || t);
  let changes = 0;

  // Parents first, so new tables can reference them
  for (const model of sequelize.modelManager.getModelsTopoSortedByForeignKey().reverse()) {
    const table = model.getTableName();

    if (!existingTables.includes(table)) {
      await model.sync();
      console.log(`+ table ${table}`);
      changes++;
      continue;
    }

    const columns = await queryInterface.describeTable(table);
    for (const attribute of Object.values(model.rawAttributes)) {
      const column = attribute.field || attribute.fieldName;
      if (columns[column] || attribute.type.key === 'VIRTUAL') continue;

      const hasDefault = attribute.defaultValue !== undefined;
      await queryInterface.addColumn(table, column, {
        type: attribute.type,
        // A NOT NULL column without a default cannot be added to a table with rows
        allowNull: hasDefault ? attribute.allowNull !== false : true,
        defaultValue: attribute.defaultValue,
        references: attribute.references
      });
      console.log(`+ column ${table}.${column}`);
      changes++;

      if (table === 'bookings' && column === 'subtotal') {
        await sequelize.query('UPDATE bookings SET subtotal = "totalAmount" WHERE subtotal IS NULL');
      }
    }
  }

  console.log(changes ? `Migration done: ${changes} change(s).` : 'Schema already up to date.');
}

migrate()
  .catch(error => {
    console.error('Migration failed:', error.message);
    process.exitCode = 1;
  })
  .finally(() => sequelize.close());
