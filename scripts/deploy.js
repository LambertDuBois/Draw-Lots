const hre = require("hardhat");
const fs = require("fs");
const path = require("path");

async function main() {
  const fortuneLibraryLength = parseInt(process.env.FORTUNE_LIBRARY_LENGTH || "50", 10);
  const dailyFreeDraws = parseInt(process.env.DAILY_FREE_DRAWS || "1", 10);
  const extraDrawFeeWei = BigInt(process.env.EXTRA_DRAW_FEE_WEI || "0");
  const baseTokenURI = process.env.BASE_TOKEN_URI || "https://example.com/fortune/";

  const Factory = await hre.ethers.getContractFactory("FortuneDraw");
  const contract = await Factory.deploy(
    fortuneLibraryLength,
    dailyFreeDraws,
    extraDrawFeeWei,
    baseTokenURI
  );
  await contract.waitForDeployment();
  const address = await contract.getAddress();

  console.log("FortuneDraw deployed to:", address);
  console.log("Constructor params:", { fortuneLibraryLength, dailyFreeDraws, extraDrawFeeWei: extraDrawFeeWei.toString(), baseTokenURI });

  const networkName = hre.network.name;
  const net = await hre.ethers.provider.getNetwork();
  const chainId = Number(net.chainId);
  const deploymentsDir = path.join(__dirname, '..', 'deployments');
  fs.mkdirSync(deploymentsDir, { recursive: true });
  const outPath = path.join(deploymentsDir, `${networkName}.json`);
  const artifact = await hre.artifacts.readArtifact("FortuneDraw");
  fs.writeFileSync(outPath, JSON.stringify({ address, chainId, network: networkName, abi: artifact.abi }, null, 2));
  console.log("Saved deployment to:", outPath);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});


