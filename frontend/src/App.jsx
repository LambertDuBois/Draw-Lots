import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ethers } from 'ethers'
import abiJson from './abi/FortuneDraw.json'
import axios from 'axios'
import './App.css'

// FHEVM integration (relayer SDK on public networks, mock on local Hardhat)
// Minimal, adapted from template's useFhevm/useFHECounter patterns
import { RelayerSDKLoader } from './fhevm/internal/RelayerSDKLoader'
import { createFhevmInstance } from './fhevm/internal/fhevm'
import { GenericStringInMemoryStorage } from './fhevm/GenericStringStorage'
import { FhevmDecryptionSignature } from './fhevm/FhevmDecryptionSignature'

const DEFAULT_BACKEND_PORTS = [3001, 3002, 3003, 3004, 3005, 3006, 3007]
async function resolveBackendUrl() {
  const baseEnv = import.meta.env.VITE_BACKEND_URL
  const bases = []
  if (baseEnv) bases.push(baseEnv)
  const origin = window.location.origin
  const [protocol, host] = (() => {
    try {
      const u = new URL(origin)
      return [u.protocol, u.hostname]
    } catch {
      return ['http:', 'localhost']
    }
  })()
  DEFAULT_BACKEND_PORTS.forEach(p => bases.push(`${protocol}//${host}:${p}`))
  for (const base of bases) {
    try {
      const { data } = await axios.get(`${base}/health`, { timeout: 1000 })
      if (data?.ok) return base
    } catch (_) {}
  }
  return baseEnv || 'http://localhost:3001'
}
const CONTRACT_ADDRESS = import.meta.env.VITE_CONTRACT_ADDRESS || ''
const DEFAULT_MOCK_CHAINS = { 31337: 'http://localhost:8545' }

function useEthers() {
  const [provider, setProvider] = useState(null)
  const [signer, setSigner] = useState(null)
  const [address, setAddress] = useState('')

  const connect = useCallback(async () => {
    if (!window.ethereum) throw new Error('No wallet found')
    const prov = new ethers.BrowserProvider(window.ethereum)
    await prov.send('eth_requestAccounts', [])
    const s = await prov.getSigner()
    setProvider(prov)
    setSigner(s)
    setAddress(await s.getAddress())
  }, [])

  return { provider, signer, address, connect }
}

function getContract(signerOrProvider) {
  if (!CONTRACT_ADDRESS) throw new Error('Missing VITE_CONTRACT_ADDRESS')
  return new ethers.Contract(CONTRACT_ADDRESS, abiJson.abi, signerOrProvider)
}

// UI Components
const Card = ({ children, className = '', ...props }) => (
  <div className={`card ${className}`} {...props}>
    {children}
  </div>
)

const Button = ({ children, variant = 'primary', size = 'md', loading = false, disabled = false, ...props }) => (
  <button 
    className={`btn btn-${variant} btn-${size} ${loading ? 'loading' : ''}`}
    disabled={disabled || loading}
    {...props}
  >
    {loading ? <span className="spinner"></span> : children}
  </button>
)

const Badge = ({ children, variant = 'default' }) => (
  <span className={`badge badge-${variant}`}>
    {children}
  </span>
)

const Modal = ({ isOpen, onClose, children }) => {
  if (!isOpen) return null
  
  return (
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal-content" onClick={e => e.stopPropagation()}>
        <button className="modal-close" onClick={onClose}>×</button>
        {children}
      </div>
    </div>
  )
}

const FortuneCard = ({ draw, onDecrypt, onMint, loading }) => {
  const getCategoryColor = (category) => {
    const colors = {
      'Career': 'purple',
      'Wealth': 'gold',
      'Love': 'pink',
      'Health': 'green'
    }
    return colors[category] || 'blue'
  }

  const formatDate = (timestamp) => {
    return new Date(timestamp * 1000).toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    })
  }

  return (
    <Card className="fortune-card">
      <div className="fortune-header">
        <div className="fortune-id">#{draw.id}</div>
        <div className="fortune-date">{formatDate(draw.timestamp)}</div>
      </div>
      
      <div className="fortune-content">
        {draw.showCipher ? (
          <div className="encrypted-content">
            <div className="mystery-box">
              <div className="mystery-icon">🔮</div>
              <div className="mystery-text">Your fortune awaits...</div>
              <div className="encrypted-label">Encrypted Oracle</div>
            </div>
          </div>
        ) : (
          <div className="revealed-content">
            <div className="fortune-title">{draw.plaintext?.title}</div>
            <div className="fortune-description">{draw.plaintext?.description}</div>
            <Badge variant={getCategoryColor(draw.plaintext?.category)}>
              {draw.plaintext?.category}
            </Badge>
          </div>
        )}
      </div>
      
      <div className="fortune-actions">
        {draw.showCipher && (
          <Button 
            variant="secondary" 
            onClick={() => onDecrypt(draw)}
            disabled={loading}
          >
            🔓 Reveal Fortune
          </Button>
        )}
        <Button 
          variant={draw.minted ? 'success' : 'primary'}
          onClick={() => onMint(draw)}
          disabled={draw.minted || loading}
        >
          {draw.minted ? '✅ Minted' : '🎨 Mint NFT'}
        </Button>
      </div>
    </Card>
  )
}

export default function App() {
  const { provider, signer, address, connect } = useEthers()
  const [draws, setDraws] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [backendUrl, setBackendUrl] = useState('')
  const [chainId, setChainId] = useState(undefined)
  const [fhevmReady, setFhevmReady] = useState(false)
  const fhevmInstanceRef = useRef(undefined)
  const fhevmSigStorage = useRef(new GenericStringInMemoryStorage())
  const sameChainRef = useRef((cid) => chainId === cid)
  const sameSignerRef = useRef((s) => signer && s && signer.address === s.address)
  const [showDrawModal, setShowDrawModal] = useState(false)

  const connected = !!address

  // Establish chainId when provider is present
  useEffect(() => {
    const detect = async () => {
      if (!provider) return
      try {
        const cidHex = await provider.send('eth_chainId', [])
        const cid = parseInt(cidHex, 16)
        setChainId(cid)
      } catch {}
    }
    detect()
  }, [provider])

  // Initialize FHEVM instance for network (Relayer SDK on sepolia; mock on 31337)
  useEffect(() => {
    let aborted = false
    const run = async () => {
      try {
        if (!provider || !chainId) return
        // If local hardhat with FHEVM node metadata -> mock, else use relayer SDK via loader
        const controller = new AbortController()
        const instance = await createFhevmInstance({
          provider: provider,
          mockChains: DEFAULT_MOCK_CHAINS,
          signal: controller.signal,
          onStatusChange: () => {}
        })
        if (aborted) return
        fhevmInstanceRef.current = instance
        setFhevmReady(true)
      } catch (e) {
        // As a fallback, try to load the relayer SDK script (public networks)
        try {
          const loader = new RelayerSDKLoader({})
          await loader.load()
          // On public network, createFhevmInstance will pick relayer path
          const controller = new AbortController()
          const instance = await createFhevmInstance({
            provider: provider,
            mockChains: {},
            signal: controller.signal,
            onStatusChange: () => {}
          })
          if (aborted) return
          fhevmInstanceRef.current = instance
          setFhevmReady(true)
        } catch (e2) {
          console.warn('FHEVM init failed', e2)
          setFhevmReady(false)
        }
      }
    }
    run()
    return () => {
      aborted = true
    }
  }, [provider, chainId])

  const loadMyDraws = useCallback(async () => {
    if (!signer) return
    try {
      setLoading(true)
      setError('')
      const c = getContract(signer)
      const pageSize = 50
      const res = await c.getMyDraws(0, pageSize)
      const list = res.map(d => ({
        id: Number(d.id),
        timestamp: Number(d.timestamp),
        minted: Boolean(d.minted),
        showCipher: true,
        plaintext: null,
        // contract now returns encrypted handle (bytes32-like string)
        encHandle: d.encFortuneIndex
      }))
      setDraws(list.reverse())
    } catch (e) {
      console.error(e)
      setError(e.message || 'Failed to load your fortunes')
    } finally {
      setLoading(false)
    }
  }, [signer])

  useEffect(() => {
    resolveBackendUrl().then(setBackendUrl).catch(() => {})
  }, [])

  useEffect(() => {
    if (signer) {
      loadMyDraws()
    }
  }, [signer, loadMyDraws])

  const onDraw = useCallback(async () => {
    if (!signer) return
    try {
      setLoading(true)
      setError('')
      const c = getContract(signer)
      const tx = await c.draw()
      const receipt = await tx.wait()
      setShowDrawModal(false)
      await loadMyDraws()
    } catch (e) {
      console.error(e)
      setError(e.message || 'Failed to draw fortune')
    } finally {
      setLoading(false)
    }
  }, [signer, loadMyDraws])

  const onDecrypt = useCallback(async (draw) => {
    if (!signer || !fhevmInstanceRef.current || !CONTRACT_ADDRESS) return
    try {
      setLoading(true)
      setError('')

      const instance = fhevmInstanceRef.current
      // Load or sign user decryption signature once (cached in-memory)
      const sig = await FhevmDecryptionSignature.loadOrSign(
        instance,
        [CONTRACT_ADDRESS],
        signer,
        fhevmSigStorage.current
      )
      if (!sig) throw new Error('Unable to get FHEVM decryption signature')

      // Call userDecrypt with the encrypted handle of this draw
      const res = await instance.userDecrypt(
        [{ handle: draw.encHandle, contractAddress: CONTRACT_ADDRESS }],
        sig.privateKey,
        sig.publicKey,
        sig.signature,
        sig.contractAddresses,
        sig.userAddress,
        sig.startTimestamp,
        sig.durationDays
      )

      // The clear index comes back as bigint
      const clearIndex = Number(res[draw.encHandle])

      // Fetch plaintext from backend index
      const { data } = await axios.get(`${backendUrl || 'http://localhost:3001'}/fortune/${clearIndex}`)
      const plaintext = data.plaintext

      const updated = draws.map(d => d.id === draw.id ? { ...d, showCipher: false, plaintext } : d)
      setDraws(updated)
    } catch (e) {
      console.error(e)
      setError(e.message || 'Failed to decrypt fortune')
    } finally {
      setLoading(false)
    }
  }, [signer, draws, backendUrl])

  const onMint = useCallback(async (draw) => {
    if (!signer) return
    try {
      setLoading(true)
      setError('')
      const c = getContract(signer)
      const tx = await c.mintFortuneNFT(draw.id)
      await tx.wait()
      await loadMyDraws()
    } catch (e) {
      console.error(e)
      setError(e.message || 'Failed to mint NFT')
    } finally {
      setLoading(false)
    }
  }, [signer, loadMyDraws])

  const formatAddress = (addr) => {
    if (!addr) return ''
    return `${addr.slice(0, 6)}...${addr.slice(-4)}`
  }

  return (
    <div className="app">
      {/* Animated Stars Background */}
      <div className="stars">
        {Array.from({ length: 50 }).map((_, i) => (
          <div
            key={i}
            className="star"
            style={{
              left: `${Math.random() * 100}%`,
              top: `${Math.random() * 100}%`,
              width: `${Math.random() * 3 + 1}px`,
              height: `${Math.random() * 3 + 1}px`,
              animationDelay: `${Math.random() * 2}s`,
              animationDuration: `${Math.random() * 3 + 2}s`
            }}
          />
        ))}
      </div>

      <div className="container">
        <header className="header">
          <h1 className="title">Fortune Draw</h1>
          <p className="subtitle">Discover your destiny on the blockchain</p>
        </header>

        <div className="wallet-section">
          <Card className="wallet-card">
            {!connected ? (
              <div className="connect-prompt">
                <h2 className="connect-title">Connect Your Wallet</h2>
                <p className="connect-subtitle">
                  Connect your Web3 wallet to start drawing fortunes
                </p>
                <Button variant="primary" size="lg" onClick={connect}>
                  🔗 Connect Wallet
                </Button>
              </div>
            ) : (
              <div>
                <div className="wallet-info">
                  <div>
                    <div style={{ marginBottom: '0.5rem', color: '#666' }}>Connected Wallet</div>
                    <div className="wallet-address">{formatAddress(address)}</div>
                  </div>
                  <Button variant="secondary" onClick={loadMyDraws} loading={loading}>
                    🔄 Refresh
                  </Button>
                </div>
                
                <div className="draw-section">
                  <Button 
                    variant="primary" 
                    size="lg" 
                    onClick={() => setShowDrawModal(true)}
                    disabled={loading}
                  >
                    🔮 Draw Your Fortune
                  </Button>
                </div>
              </div>
            )}
          </Card>
        </div>

        {error && (
          <div className="error-message">
            ⚠️ {error}
          </div>
        )}

        {connected && (
          <div>
            {draws.length === 0 ? (
              <div className="empty-state">
                <div className="empty-icon">🌟</div>
                <h3 className="empty-title">No Fortunes Yet</h3>
                <p className="empty-subtitle">
                  Draw your first fortune to see your destiny unfold
                </p>
              </div>
            ) : (
              <div className="fortunes-grid">
                {draws.map(draw => (
                  <FortuneCard
                    key={draw.id}
                    draw={draw}
                    onDecrypt={onDecrypt}
                    onMint={onMint}
                    loading={loading}
                  />
                ))}
              </div>
            )}
          </div>
        )}

        <Modal isOpen={showDrawModal} onClose={() => setShowDrawModal(false)}>
          <div className="draw-modal-content">
            <h2 className="draw-modal-title">Choose Your Fortune</h2>
            <p className="draw-modal-subtitle">
              Select how you'd like to draw your fortune from the mystical oracle
            </p>
            <div className="draw-options">
              <Button 
                variant="primary" 
                size="lg"
                onClick={() => onDraw(false)}
                loading={loading}
              >
                🆓 Free Draw
              </Button>
              
            </div>
          </div>
        </Modal>
      </div>
    </div>
  )
}


