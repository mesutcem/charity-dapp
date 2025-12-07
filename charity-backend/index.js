const express = require("express");
const cors = require("cors");
const sqlite3 = require("sqlite3").verbose();
const { exec } = require("child_process");

// Sui JS SDK (event okumak için)
const { SuiClient } = require("@mysten/sui/client");

// ---------- SUI CLIENT ---------- //

const suiClient = new SuiClient({
  url: "https://fullnode.testnet.sui.io:443", // testnet fullnode
});

// ---------- EXPRESS APP ---------- //

const app = express();
app.use(cors());
app.use(express.json());

// ---------- DB SETUP ---------- //

const db = new sqlite3.Database("charity.db");

db.serialize(() => {
  db.run(`
    CREATE TABLE IF NOT EXISTS recipients (
      address TEXT PRIMARY KEY,
      name TEXT,
      note TEXT,
      stk1_verified INTEGER DEFAULT 0,
      stk2_verified INTEGER DEFAULT 0,
      stk3_verified INTEGER DEFAULT 0,
      stk4_verified INTEGER DEFAULT 0
    )
  `);
});

// ---------- API: RECIPIENTS ---------- //

// Tüm alıcıları getir
app.get("/api/recipients", (req, res) => {
  db.all("SELECT * FROM recipients", [], (err, rows) => {
    if (err) return res.status(500).json({ error: err.message });

    res.json(
      rows.map((r) => ({
        address: r.address,
        name: r.name,
        note: r.note,
        stk1: !!r.stk1_verified,
        stk2: !!r.stk2_verified,
        stk3: !!r.stk3_verified,
        stk4: !!r.stk4_verified,
      }))
    );
  });
});

// Yeni alıcı ekle veya güncelle
app.post("/api/recipients", (req, res) => {
  const { address, name, note, stk1, stk2, stk3, stk4 } = req.body;
  if (!address) return res.status(400).json({ error: "address gerekli" });

  const s1 = stk1 ? 1 : 0;
  const s2 = stk2 ? 1 : 0;
  const s3 = stk3 ? 1 : 0;
  const s4 = stk4 ? 1 : 0;

  db.run(
    `
    INSERT INTO recipients (
      address,
      name,
      note,
      stk1_verified,
      stk2_verified,
      stk3_verified,
      stk4_verified
    )
    VALUES (?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(address) DO UPDATE SET
      name = excluded.name,
      note = excluded.note,
      stk1_verified = excluded.stk1_verified,
      stk2_verified = excluded.stk2_verified,
      stk3_verified = excluded.stk3_verified,
      stk4_verified = excluded.stk4_verified
  `,
    [address, name || null, note || null, s1, s2, s3, s4],
    function (err) {
      if (err) return res.status(500).json({ error: err.message });
      res.json({ ok: true });
    }
  );
});

// ---------- AUTO LOTTERY CONFIG ---------- //

const PACKAGE_ID =
  "0xbbbbfb93c1336ba5ff059d772a5cc829d6a6e93d3652f9dfcfb5ea38251b9e1c";
const MODULE = "charity";
const TREASURY_ID =
  "0x540f7ea0ea68de4f5685dcc7fa4347ba64d84054c423e199d6f4b558b2016ca2";

const MIN_POOL = 10_000_000; // 0.16 SUI (mist)

// ---------- SUI EVENT OKUMA (ARTIK CLI YOK) ---------- //

async function getDonationEvents() {
  try {
    const res = await suiClient.queryEvents({
      query: {
        MoveEventType: `${PACKAGE_ID}::${MODULE}::DonationEvent`,
      },
      limit: 100,
    });

    return res.data || [];
  } catch (e) {
    console.error("getDonationEvents error:", e);
    return [];
  }
}

async function getPayoutEvents() {
  try {
    const res = await suiClient.queryEvents({
      query: {
        MoveEventType: `${PACKAGE_ID}::${MODULE}::PayoutEvent`,
      },
      limit: 100,
    });

    return res.data || [];
  } catch (e) {
    console.error("getPayoutEvents error:", e);
    return [];
  }
}

async function getTreasuryBalance() {
  try {
    const obj = await suiClient.getObject({
      id: TREASURY_ID,
      options: { showContent: true },
    });

    // console.dir(obj, { depth: null }); // istersen debug için bırakabilirsin

    const valueStr =
      obj.data?.content?.fields?.vault?.fields?.balance ?? "0";

    console.log("getTreasuryBalance valueStr:", valueStr);

    return Number(valueStr);
  } catch (e) {
    console.error("getTreasuryBalance error:", e);
    return 0;
  }
}



async function getEligibleRecipients() {
  return new Promise((resolve, reject) => {
    db.all(
      `
      SELECT * FROM recipients
      WHERE stk1_verified = 1
        AND stk2_verified = 1
        AND stk3_verified = 1
        AND stk4_verified = 1
      `,
      [],
      (err, rows) => {
        if (err) return reject(err);
        resolve(rows);
      }
    );
  });
}

// ---------- TREASURY'DEN ÖDEME (payout_all) ---------- //

async function payoutAllToWinner(address) {
  return new Promise((resolve, reject) => {
    const cmd =
      `sui client call ` +
      `--package ${PACKAGE_ID} ` +
      `--module ${MODULE} ` +
      `--function payout_all ` +
      `--args ${TREASURY_ID} ${address} ` +
      `--gas-budget 100000000`;

    console.log(">>> Çalıştırılan payout komutu:", cmd);

    exec(cmd, (err, stdout, stderr) => {
      console.log(">>> stdout:", stdout);
      console.log(">>> stderr:", stderr);
      if (err) return reject(err);
      resolve(stdout);
    });
  });
}

// ---------- AUTO LOTTERY LOOP ---------- //

async function autoLotteryCheck() {
  try {
    // Eventleri yine okuyalım (özeti/log için kullanmak isteyebilirsin)
    const donations = await getDonationEvents();
    const payouts = await getPayoutEvents();

    // Asıl kasa miktarını Treasury objesinden oku
    const remaining = await getTreasuryBalance();

    console.log(
      "Kasa (treasury objesine göre):",
      remaining / 1_000_000_000,
      "SUI"
    );

    if (remaining < MIN_POOL) return;

    console.log(
      ">>> Kasa 0.16 SUI sınırını geçti. Çekiliş başlatılıyor..."
    );

    const candidates = await getEligibleRecipients();
    if (candidates.length === 0) {
      console.log(">>> STK'ları tam olan kimse yok, çekiliş iptal.");
      return;
    }

    const winner =
      candidates[Math.floor(Math.random() * candidates.length)];
    console.log(">>> Kazanan:", winner.address);

    await payoutAllToWinner(winner.address);
    console.log(">>> payout_all çağrıldı, kasa boşaltıldı.");
  } catch (err) {
    console.error("Auto lottery error:", err);
  }
}


// Her 20 saniyede bir kontrol et
setInterval(autoLotteryCheck, 20_000);
console.log("Otomatik çekiliş sistemi çalışıyor...");

// ---------- SERVER ---------- //

const PORT = 4000;
app.listen(PORT, () => {
  console.log(`Backend API dinlemede: http://localhost:${PORT}`);
});
