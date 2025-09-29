const fs = require('fs');
const path = require('path');

const source = path.join(__dirname, '..', 'artifacts', 'contracts', 'FortuneDraw.sol', 'FortuneDraw.json');
const targetDir = path.join(__dirname, '..', 'frontend', 'src', 'abi');
const target = path.join(targetDir, 'FortuneDraw.json');

if (!fs.existsSync(source)) {
  console.error('ABI not found. Compile first: npx hardhat compile');
  process.exit(1);
}

const raw = JSON.parse(fs.readFileSync(source, 'utf8'));
const abiOnly = { abi: raw.abi };

fs.mkdirSync(targetDir, { recursive: true });
fs.writeFileSync(target, JSON.stringify(abiOnly, null, 2));
console.log('ABI copied to', target);


