require("dotenv").config();
require("@nomicfoundation/hardhat-toolbox");

// 仅在本地网络启用 FHEVM 插件，避免在公共 RPC（如 sepolia）上调用 anvil 专有方法
function getCliNetwork() {
  const idx = process.argv.indexOf("--network");
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return undefined;
}
const hhNetwork = process.env.HARDHAT_NETWORK || getCliNetwork() || "hardhat";
const enableFhevmPlugin = (hhNetwork === "hardhat" || hhNetwork === "localhost") && process.env.FHEVM_PLUGIN_DISABLE !== "1";
if (enableFhevmPlugin) {
  require("@fhevm/hardhat-plugin");
}

// Prefer MNEMONIC if provided; fallback to PRIVATE_KEY; otherwise empty
const sepoliaAccounts = process.env.MNEMONIC
  ? { mnemonic: process.env.MNEMONIC }
  : (process.env.PRIVATE_KEY ? [process.env.PRIVATE_KEY] : []);

/** @type import('hardhat/config').HardhatUserConfig */
module.exports = {
  solidity: {
    version: "0.8.27",
    settings: {
      optimizer: { enabled: true, runs: 800 },
      evmVersion: "cancun",
    },
  },
  networks: {
    hardhat: {
      chainId: 31337,
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },
    sepolia: {
      url: process.env.SEPOLIA_RPC_URL || "",
      accounts: sepoliaAccounts,
      chainId: 11155111,
    },
  },
};


