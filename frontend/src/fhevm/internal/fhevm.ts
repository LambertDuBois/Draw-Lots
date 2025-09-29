import { isAddress, Eip1193Provider, JsonRpcProvider } from "ethers";
import { RelayerSDKLoader, isFhevmWindowType } from "./RelayerSDKLoader";
import { SDK_CDN_URL } from "./constants";

class FhevmAbortError extends Error {
  constructor(message = "FHEVM operation was cancelled") {
    super(message);
    this.name = "FhevmAbortError";
  }
}

const isFhevmInitialized = (): boolean => {
  if (!isFhevmWindowType(window, console.log)) return false;
  return (window as any).relayerSDK.__initialized__ === true;
};

const fhevmLoadSDK = async () => {
  const loader = new RelayerSDKLoader({ trace: console.log });
  return loader.load();
};

const fhevmInitSDK = async (options?: unknown) => {
  if (!isFhevmWindowType(window, console.log)) {
    throw new Error("window.relayerSDK is not available");
  }
  const result = await (window as any).relayerSDK.initSDK(options);
  (window as any).relayerSDK.__initialized__ = result;
  if (!result) throw new Error("window.relayerSDK.initSDK failed.");
  return true;
};

async function getChainId(providerOrUrl: Eip1193Provider | string): Promise<number> {
  if (typeof providerOrUrl === "string") {
    const provider = new JsonRpcProvider(providerOrUrl);
    return Number((await provider.getNetwork()).chainId);
  }
  const chainId = await providerOrUrl.request({ method: "eth_chainId" });
  return Number.parseInt(chainId as string, 16);
}

async function getWeb3Client(rpcUrl: string) {
  const rpc = new JsonRpcProvider(rpcUrl);
  try {
    const version = await rpc.send("web3_clientVersion", []);
    return version;
  } finally {
    rpc.destroy();
  }
}

async function getFHEVMRelayerMetadata(rpcUrl: string) {
  const rpc = new JsonRpcProvider(rpcUrl);
  try {
    const version = await rpc.send("fhevm_relayer_metadata", []);
    return version;
  } finally {
    rpc.destroy();
  }
}

async function tryFetchFHEVMHardhatNodeRelayerMetadata(rpcUrl: string) {
  const version = await getWeb3Client(rpcUrl);
  if (typeof version !== "string" || !version.toLowerCase().includes("hardhat")) {
    return undefined;
  }
  try {
    const metadata = await getFHEVMRelayerMetadata(rpcUrl);
    if (!metadata || typeof metadata !== "object") return undefined;
    if (!("ACLAddress" in metadata) || typeof metadata.ACLAddress !== "string") return undefined;
    if (!("InputVerifierAddress" in metadata) || typeof metadata.InputVerifierAddress !== "string") return undefined;
    if (!("KMSVerifierAddress" in metadata) || typeof metadata.KMSVerifierAddress !== "string") return undefined;
    return metadata;
  } catch {
    return undefined;
  }
}

type FhevmInstance = any;

export const createFhevmInstance = async (parameters: {
  provider: Eip1193Provider | string;
  mockChains?: Record<number, string>;
  signal: AbortSignal;
  onStatusChange?: (status: string) => void;
}): Promise<FhevmInstance> => {
  const { signal, provider: providerOrUrl, mockChains, onStatusChange } = parameters;
  const throwIfAborted = () => { if (signal.aborted) throw new FhevmAbortError(); };
  const notify = (s: string) => { onStatusChange && onStatusChange(s); };

  const chainId = await getChainId(providerOrUrl);
  let rpcUrl = typeof providerOrUrl === "string" ? providerOrUrl : undefined;
  const _mockChains = { 31337: "http://localhost:8545", ...(mockChains ?? {}) } as Record<number, string>;
  if (Object.hasOwn(_mockChains, chainId)) {
    if (!rpcUrl) rpcUrl = _mockChains[chainId];
    const metadata = await tryFetchFHEVMHardhatNodeRelayerMetadata(rpcUrl!);
    if (metadata) {
      notify("creating");
      const fhevmMock = await import("./mock/fhevmMock");
      const instance = await fhevmMock.fhevmMockCreateInstance({ rpcUrl: rpcUrl!, chainId, metadata });
      throwIfAborted();
      return instance;
    }
  }

  // Public network path (Relayer SDK)
  throwIfAborted();
  if (!isFhevmWindowType(window, console.log)) {
    notify("sdk-loading");
    await fhevmLoadSDK();
    throwIfAborted();
    notify("sdk-loaded");
  }
  if (!isFhevmInitialized()) {
    notify("sdk-initializing");
    await fhevmInitSDK();
    throwIfAborted();
    notify("sdk-initialized");
  }
  const relayerSDK = (window as any).relayerSDK;
  notify("creating");
  const instance = await relayerSDK.createInstance({ ...relayerSDK.SepoliaConfig, network: providerOrUrl });
  throwIfAborted();
  return instance;
};


