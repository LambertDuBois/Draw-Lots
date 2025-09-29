// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import "@openzeppelin/contracts/token/ERC721/ERC721.sol";
import "@openzeppelin/contracts/access/Ownable.sol";
import "@openzeppelin/contracts/utils/Strings.sol";
import {FHE, euint32, externalEuint32} from "@fhevm/solidity/lib/FHE.sol";

/**
 * @title FortuneDraw (FHEVM)
 * @notice Demonstrates storing the fortune index as encrypted data on-chain and decrypting it client-side via FHEVM.
 * Randomness here remains pseudo-random and not production-grade.
 */
contract FortuneDraw is ERC721, Ownable {
    using Strings for uint256;

    struct DrawInfo {
        uint256 id;
        address user;
        uint64 timestamp;
        bool minted;
        // Encrypted fortune index
        euint32 encFortuneIndex;
    }

    event FortuneDrawn(address indexed user, uint256 indexed drawId, euint32 encFortuneIndex, bool paid);
    event FortuneMinted(address indexed user, uint256 indexed drawId, uint256 indexed tokenId);

    uint256 public fortuneLibraryLength; // total fortunes off-chain
    uint256 public dailyFreeDraws; // free draws per day per wallet
    uint256 public extraDrawFeeWei; // fee for paid draws
    string private baseTokenURI;

    uint256 private nextDrawId = 1; // draw ids start at 1

    // drawId => info
    mapping(uint256 => DrawInfo) public draws;
    // user => draw ids
    mapping(address => uint256[]) private userDrawIds;
    // user => day => count
    mapping(address => mapping(uint32 => uint32)) private freeDrawsPerDay;

    constructor(
        uint256 _fortuneLibraryLength,
        uint256 _dailyFreeDraws,
        uint256 _extraDrawFeeWei,
        string memory _baseTokenURI
    ) ERC721("FortuneDrawNFT", "FDNFT") Ownable() {
        require(_fortuneLibraryLength > 0, "library length = 0");
        fortuneLibraryLength = _fortuneLibraryLength;
        dailyFreeDraws = _dailyFreeDraws;
        extraDrawFeeWei = _extraDrawFeeWei;
        baseTokenURI = _baseTokenURI;
    }

    // ------------------------- admin -------------------------
    function setBaseTokenURI(string calldata newBase) external onlyOwner {
        baseTokenURI = newBase;
    }

    function setDailyFreeDraws(uint256 value) external onlyOwner {
        dailyFreeDraws = value;
    }

    function setExtraDrawFeeWei(uint256 value) external onlyOwner {
        extraDrawFeeWei = value;
    }

    function setFortuneLibraryLength(uint256 length_) external onlyOwner {
        require(length_ > 0, "length = 0");
        fortuneLibraryLength = length_;
    }

    function withdraw(address payable to) external onlyOwner {
        require(to != address(0), "zero to");
        to.transfer(address(this).balance);
    }

    // ------------------------- draws -------------------------
    function draw() external returns (uint256 drawId, euint32 encIndex) {
        uint32 day = uint32(block.timestamp / 1 days);
        require(freeDrawsPerDay[msg.sender][day] < dailyFreeDraws, "daily limit reached");
        freeDrawsPerDay[msg.sender][day] += 1;
        return _createDraw(false);
    }

    function drawPaid() external payable returns (uint256 drawId, euint32 encIndex) {
        require(extraDrawFeeWei > 0, "paid disabled");
        require(msg.value >= extraDrawFeeWei, "fee too low");
        return _createDraw(true);
    }

    function _createDraw(bool paid) internal returns (uint256 drawId, euint32 encIndex) {
        // Pseudo-randomness -> plaintext index
        uint256 rnd = uint256(keccak256(abi.encodePacked(
            block.timestamp,
            block.prevrandao,
            blockhash(block.number - 1),
            msg.sender,
            nextDrawId
        )));
        uint32 fortuneIndex = fortuneLibraryLength > 0 ? uint32(rnd % fortuneLibraryLength) : 0;

        // Encrypt the index on-chain to euint32
        encIndex = FHE.asEuint32(fortuneIndex);

        drawId = nextDrawId++;
        draws[drawId] = DrawInfo({
            id: drawId,
            user: msg.sender,
            timestamp: uint64(block.timestamp),
            minted: false,
            encFortuneIndex: encIndex
        });
        userDrawIds[msg.sender].push(drawId);

        // Allow the contract itself and the user to decrypt this handle
        FHE.allowThis(encIndex);
        FHE.allow(encIndex, msg.sender);

        emit FortuneDrawn(msg.sender, drawId, encIndex, paid);
    }

    // ------------------------- views -------------------------
    function getMyDrawsCount() external view returns (uint256) {
        return userDrawIds[msg.sender].length;
    }

    struct DrawView {
        uint256 id;
        uint64 timestamp;
        bool minted;
        euint32 encFortuneIndex;
    }

    function getMyDraws(uint256 offset, uint256 limit) external view returns (DrawView[] memory) {
        uint256[] storage ids = userDrawIds[msg.sender];
        uint256 n = ids.length;
        if (offset >= n) {
            return new DrawView[](0);
        }
        uint256 end = offset + limit;
        if (end > n) end = n;
        uint256 size = end - offset;
        DrawView[] memory out = new DrawView[](size);
        for (uint256 i = 0; i < size; i++) {
            DrawInfo storage d = draws[ids[offset + i]];
            out[i] = DrawView({ id: d.id, timestamp: d.timestamp, minted: d.minted, encFortuneIndex: d.encFortuneIndex });
        }
        return out;
    }

    // ------------------------- NFT -------------------------
    function mintFortuneNFT(uint256 drawId) external returns (uint256 tokenId) {
        DrawInfo storage d = draws[drawId];
        require(d.user == msg.sender, "not your draw");
        require(!d.minted, "already minted");
        tokenId = drawId; // tokenId == drawId
        d.minted = true;
        _safeMint(msg.sender, tokenId);
        emit FortuneMinted(msg.sender, drawId, tokenId);
    }

    function _baseURI() internal view override returns (string memory) {
        return baseTokenURI;
    }

    function tokenURI(uint256 tokenId) public view override returns (string memory) {
        require(_exists(tokenId), "ERC721: URI query for nonexistent token");
        // For NFT metadata we do not decrypt on-chain; keep base URI pattern by using tokenId
        return string(abi.encodePacked(_baseURI(), tokenId.toString()));
    }
}


