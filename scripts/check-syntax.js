// Syntax-checks every backend and frontend JavaScript file.
const { execFileSync } = require('child_process'); const fs = require('fs'); const path = require('path');
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? (e.name === 'node_modules' ? [] : walk(path.join(d, e.name))) : [path.join(d, e.name)]));
let bad = 0;
for (const f of ['backend', 'scripts', 'tests'].flatMap((d) => walk(path.join(__dirname, '..', d))).filter((f) => f.endsWith('.js'))) { try { execFileSync(process.execPath, ['--check', f], { stdio: 'pipe' }); } catch (e) { bad++; console.error('FAIL', f, e.stderr.toString()); } }
for (const f of walk(path.join(__dirname, '..', 'frontend')).filter((f) => f.endsWith('.js'))) { try { execFileSync(process.execPath, ['--check', '--input-type=module'], { input: fs.readFileSync(f), stdio: ['pipe', 'pipe', 'pipe'] }); } catch (e) { bad++; console.error('FAIL', f, e.stderr.toString()); } }
console.log(bad ? `${bad} file(s) failed` : 'All files OK'); process.exit(bad ? 1 : 0);
