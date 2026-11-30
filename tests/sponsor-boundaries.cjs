const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const test = require('node:test');

const source = fs.readFileSync(require.resolve('../app.js'), 'utf8');
const detector = vm.createContext({});
for (const name of ['corruptAdText', 'extendAdDisclosures', 'joinSponsorIntroductions']) {
  const start = source.indexOf('function ' + name + '(');
  assert.ok(start >= 0);
  vm.runInContext(source.slice(start, source.indexOf('\n}', start) + 2), detector);
}

const lines = [
  [1674.48, 1677.68, 'Individual results may vary. Featured products include compounded drug'],
  [1677.68, 1680.04, 'products which FDA does not approve or verify for'],
  [1680, 1681.66, 'safety effectiveness or quality.'],
  [1681.66, 1682.66, 'Prescription required.'],
  [1682.66, 1684.88, 'Price varies based on product and subscription plan.'],
  [1684.88, 1689.88, 'See website for full details, restrictions, and important safety information.'],
  [1689.88, 1695, 'One of the simplest, most powerful ways to build wealth is something that most people overlook.'],
  [1695, 1696, 'Actually,'],
  [1695, 1700.12, 'earning interest on your savings. But here’s the problem. Most banks pay you next to nothing,'],
  [1700.12, 1705.08, 'a fraction of a percent. Your money just sits there doing nothing for you. That’s where today’s'],
  [1705.08, 1709.96, 'sponsor, SoFi comes in, the everything app for smarter money with SoFi.'],
  [1751.04, 1755.04, 'SoFi Checking & Savings is offered through SoFi Bank, NA Member F'],
  [1755, 1756, 'DIC.'],
  [1756, 1761.32, "To this day, no one knows if that’s true or who this girl actually is."],
].map(([t, end, text]) => ({t, end, text}));

function detect(rows = lines, extra = {}) {
  const record = {complete: true, lines: rows, ...extra};
  const seeds = [{start: 1625.1, end: 1677.68, confidence: 'High'},
                 {start: 1705.08, end: 1755, confidence: 'Medium'}];
  return detector.joinSponsorIntroductions(detector.extendAdDisclosures(seeds, record), record);
}
test('one skip covers 28:14 and ends on the first story line', () => {
  const ranges = detect();
  assert.equal(ranges.length, 1);
  assert.equal(ranges[0].start, 1625.1);
  assert.equal(ranges[0].end, 1756);
});
test('preserve intervening narration and gaps in coverage', () => {
  for (const ranges of [
    detect(lines.map(l => l.t === 1700.12 ? {...l, text: 'The detectives called her family.'} : l)),
    detect(lines.filter(l => l.t !== 1700.12)),
    detect(lines, {repairAttempts: [1695]}),
  ]) {
    assert.equal(ranges.length, 2);
    assert.equal(ranges[0].end, 1689.88);
  }
});
