const { migrate } = require('../backend/config/db');
console.log('Applied:', migrate().join(', ') || '(nothing new)');
