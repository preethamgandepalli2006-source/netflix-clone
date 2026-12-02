const { migrate } = require('../backend/config/db');
migrate();
console.log(require('../backend/services/seed').bootstrap());
