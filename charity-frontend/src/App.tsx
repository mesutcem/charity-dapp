import React, {
  useEffect,
  useMemo,
  useState,
  useCallback,
} from "react";
import {
  useCurrentAccount,
  useSignAndExecuteTransaction,
  ConnectButton,
} from "@mysten/dapp-kit";
import { Transaction } from "@mysten/sui/transactions";
import { SuiClient } from "@mysten/sui/client";

/* ------------------ TİPLER ------------------ */

// Kasaya yapılan bağış event'i
type DonationEvent = {
  donor: string;
  amount: number; // mist
};

// Kasadan yapılan ödeme event'i (çekiliş kazananı)
type PayoutEvent = {
  winner: string;
  amount: number; // mist
};

type DonorRow = {
  address: string;
  totalAmount: number; // mist
};

type RecipientRow = {
  address: string;
  totalAmount: number; // mist (kazandığı toplam)
  stk1: boolean;
  stk2: boolean;
  stk3: boolean;
  stk4: boolean;
  name?: string;
  note?: string;
};

type RecipientMeta = {
  address: string;
  name?: string;
  note?: string;
  stk1: boolean;
  stk2: boolean;
  stk3: boolean;
  stk4: boolean;
};

/* ----- PACKAGE / TREASURY ----- */

const PACKAGE_ID =
  "0xbbbbfb93c1336ba5ff059d772a5cc829d6a6e93d3652f9dfcfb5ea38251b9e1c";
const MODULE = "charity";

const TREASURY_ID =
  "0x540f7ea0ea68de4f5685dcc7fa4347ba64d84054c423e199d6f4b558b2016ca2";

// 0.01 SUI
const DONATION_AMOUNT = 10_000_000;

// Eğer hiç başvuru yoksa gösterilecek dummy adres
const TEST_RECIPIENT_ADDRESS =
  "0x6be05b78e0d4d84655857cae524f14d4a3cc5931ea1e6dde7be2773167cf4d73";

/* ----- BACKEND API ----- */

const RECIPIENT_API_URL = "http://localhost:4000/api/recipients";

/* ------------------ KOMPONENT ------------------ */

const App: React.FC = () => {
  const account = useCurrentAccount();
  const { mutateAsync: signAndExecuteTransaction } =
    useSignAndExecuteTransaction();

  const [activeView, setActiveView] = useState<"dashboard" | "apply">(
    "dashboard",
  );

  const [donationEvents, setDonationEvents] = useState<DonationEvent[]>([]);
  const [payoutEvents, setPayoutEvents] = useState<PayoutEvent[]>([]);
  const [loadingEvents, setLoadingEvents] = useState(false);
  const [eventsError, setEventsError] = useState<string | null>(null);

  const [recipientMeta, setRecipientMeta] = useState<RecipientMeta[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);

  // Başvuru formu state'leri
  const [formAddress, setFormAddress] = useState("");
  const [formName, setFormName] = useState("");
  const [formNote, setFormNote] = useState("");
  const [formStk1, setFormStk1] = useState(false);
  const [formStk2, setFormStk2] = useState(false);
  const [formStk3, setFormStk3] = useState(false);
  const [formStk4, setFormStk4] = useState(false);
  const [formSubmitting, setFormSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);

  const client = useMemo(
    () => new SuiClient({ url: "https://fullnode.testnet.sui.io:443" }),
    [],
  );

  /* --------- ZİNCİRDEN EVENTLER (POLLING) --------- */

  const fetchEvents = useCallback(async () => {
    setLoadingEvents(true);
    setEventsError(null);

    try {
      // Kasaya bağış eventleri
      const donationsRes = await client.queryEvents({
        query: {
          MoveEventType: `${PACKAGE_ID}::${MODULE}::DonationEvent`,
        },
        limit: 100,
      });

      const donationsMapped: DonationEvent[] = donationsRes.data
        .map((e: any) => {
          const pj = e.parsedJson as any;
          if (!pj) return null;
          return {
            donor: pj.donor as string,
            amount: Number(pj.amount),
          };
        })
        .filter(Boolean) as DonationEvent[];

      setDonationEvents(donationsMapped);

      // Çekiliş sonrası yapılan ödemeler
      const payoutsRes = await client.queryEvents({
        query: {
          MoveEventType: `${PACKAGE_ID}::${MODULE}::PayoutEvent`,
        },
        limit: 100,
      });

      const payoutsMapped: PayoutEvent[] = payoutsRes.data
        .map((e: any) => {
          const pj = e.parsedJson as any;
          if (!pj) return null;
          return {
            winner: pj.winner as string,
            amount: Number(pj.amount),
          };
        })
        .filter(Boolean) as PayoutEvent[];

      setPayoutEvents(payoutsMapped);
    } catch (err: any) {
      console.error("Event fetch error:", err);
      setEventsError(err?.message || "Event okunurken hata oluştu");
    } finally {
      setLoadingEvents(false);
    }
  }, [client]);

  useEffect(() => {
    fetchEvents();
    const id = setInterval(fetchEvents, 10_000);
    return () => clearInterval(id);
  }, [fetchEvents]);

  /* --------- BACKEND'DEN RECIPIENT META --------- */

  const loadRecipientMeta = async () => {
    setLoadingMeta(true);
    setMetaError(null);

    try {
      const res = await fetch(RECIPIENT_API_URL);
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const data = (await res.json()) as RecipientMeta[];
      console.log("recipient meta from backend:", data);
      setRecipientMeta(
        data.map((r) => ({
          address: r.address,
          name: r.name,
          note: r.note,
          stk1: !!r.stk1,
          stk2: !!r.stk2,
          stk3: !!r.stk3,
          stk4: !!r.stk4,
        })),
      );
    } catch (err: any) {
      console.error("recipient meta fetch error:", err);
      setMetaError(err?.message || "Recipient meta okunurken hata oluştu");
    } finally {
      setLoadingMeta(false);
    }
  };

  useEffect(() => {
    loadRecipientMeta();
  }, []);

  /* --------- DONÖR TABLOSU --------- */

  const donors: DonorRow[] = useMemo(() => {
    const map = new Map<string, number>();
    for (const ev of donationEvents) {
      map.set(ev.donor, (map.get(ev.donor) || 0) + ev.amount);
    }
    return Array.from(map.entries()).map(([address, totalAmount]) => ({
      address,
      totalAmount,
    }));
  }, [donationEvents]);

  /* --------- Payout toplamlarını hesapla --------- */

  const payoutMap = useMemo(() => {
    const m = new Map<string, number>();
    for (const ev of payoutEvents) {
      m.set(ev.winner, (m.get(ev.winner) || 0) + ev.amount);
    }
    return m;
  }, [payoutEvents]);

  /* --------- BAŞVURU + Payout BİRLEŞİMİ --------- */

  const recipientsToShow: RecipientRow[] = useMemo(() => {
    const map = new Map<string, RecipientRow>();

    // 1) Backend'den gelen tüm alıcıları koy
    for (const m of recipientMeta) {
      const total = payoutMap.get(m.address) ?? 0;
      map.set(m.address, {
        address: m.address,
        name: m.name,
        note: m.note,
        stk1: m.stk1,
        stk2: m.stk2,
        stk3: m.stk3,
        stk4: m.stk4,
        totalAmount: total,
      });
    }

    // 2) Eğer payout almış ama backend'de kaydı olmayan varsa, onları da ekle
    for (const [winner, amount] of payoutMap.entries()) {
      if (!map.has(winner)) {
        map.set(winner, {
          address: winner,
          totalAmount: amount,
          stk1: false,
          stk2: false,
          stk3: false,
          stk4: false,
        });
      }
    }

    if (map.size === 0) {
      return [
        {
          address: TEST_RECIPIENT_ADDRESS,
          totalAmount: 0,
          stk1: false,
          stk2: false,
          stk3: false,
          stk4: false,
        },
      ];
    }

    return Array.from(map.values());
  }, [recipientMeta, payoutMap]);

  /* --------- KASA TOPLAMI (bağış - payout) --------- */

  const kasaToplamiMist = useMemo(() => {
    const donated = donationEvents.reduce((sum, ev) => sum + ev.amount, 0);
    const paid = payoutEvents.reduce((sum, ev) => sum + ev.amount, 0);
    const diff = donated - paid;
    return diff < 0 ? 0 : diff;
  }, [donationEvents, payoutEvents]);

  const kasaToplamiSui = kasaToplamiMist / 1_000_000_000;
  const now = new Date().toLocaleString();

  /* --------- KASAYA BAĞIŞ (TREASURY OBJECT) --------- */

  const handleDonateToPool = async () => {
    if (!account) {
      alert("Önce Sui cüzdanını bağlaman lazım.");
      return;
    }

    try {
      const tx = new Transaction();
      const [coin] = tx.splitCoins(tx.gas, [tx.pure.u64(DONATION_AMOUNT)]);

      tx.moveCall({
        target: `${PACKAGE_ID}::${MODULE}::donate_to_pool`,
        arguments: [
          tx.object(TREASURY_ID), // &mut Treasury
          coin, // Coin<SUI>
        ],
      });

      const result = await signAndExecuteTransaction({
        transaction: tx,
        chain: "sui:testnet",
      });

      console.log("Havuz bağışı tx:", result);
      alert("Bağış havuza eklendi!");

      await fetchEvents();
    } catch (err: any) {
      console.error(err);
      alert("Bağış sırasında hata: " + (err?.message || "bilinmeyen hata"));
    }
  };

  /* --------- BAĞIŞ ALMA BAŞVURUSU FORMU --------- */

  const handleRecipientApply = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setFormSuccess(null);

    if (!formAddress) {
      setFormError("Adres alanı zorunlu.");
      return;
    }

    try {
      setFormSubmitting(true);
      const res = await fetch(RECIPIENT_API_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          address: formAddress,
          name: formName || undefined,
          note: formNote || undefined,
          stk1: formStk1,
          stk2: formStk2,
          stk3: formStk3,
          stk4: formStk4,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.error || `HTTP ${res.status}`);
      }

      setFormSuccess(
        "Başvurun kaydedildi. STK durumların tabloda görünecek.",
      );
      // Formu temizle
      setFormAddress("");
      setFormName("");
      setFormNote("");
      setFormStk1(false);
      setFormStk2(false);
      setFormStk3(false);
      setFormStk4(false);

      // Meta'yı tazele
      await loadRecipientMeta();
    } catch (err: any) {
      console.error("recipient apply error:", err);
      setFormError(err?.message || "Başvuru kaydedilirken hata oluştu.");
    } finally {
      setFormSubmitting(false);
    }
  };

  const handleWalletInfo = () => {
    if (!account) {
      alert(
        "Cüzdan bağlı değil. Tarayıcıya Sui wallet eklentisi kur ve ağı testnet yap.",
      );
    } else {
      alert(`Bağlı cüzdan: ${account.address}`);
    }
  };

  /* ------------------ RENDER ------------------ */

  return (
    <div className="app-root">
      {activeView === "dashboard" && (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 360px 1fr",
            gap: "20px",
            maxWidth: "1400px",
            margin: "0 auto",
            padding: "16px",
            alignItems: "flex-start",
          }}
        >
          {/* SOL: DONÖR TABLOSU */}
          <div style={{ minWidth: "320px" }}>
            <div
              style={{
                marginBottom: "8px",
                fontSize: "12px",
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                gap: "8px",
              }}
            >
              <span>
                {account
                  ? `Bağlı cüzdan: ${account.address.slice(0, 12)}...`
                  : "Cüzdan bağlı değil"}
              </span>
            </div>

            <div className="grid-table donor-grid">
              <div className="cell cell-header">Donör</div>
              <div className="cell cell-header cell-border-left">
                Toplam Bağış
              </div>

              {donors.length === 0 && (
                <>
                  <div className="cell cell-small">Henüz bağış yok</div>
                  <div className="cell cell-small cell-border-left">-</div>
                </>
              )}

              {donors.map((d, i) => (
                <React.Fragment key={i}>
                  <div className="cell cell-small">{d.address}</div>
                  <div className="cell cell-small cell-border-left">
                    {(d.totalAmount / 1_000_000_000).toFixed(4)} SUI
                  </div>
                </React.Fragment>
              ))}
            </div>

            {(loadingEvents || loadingMeta) && (
              <div style={{ fontSize: "11px", marginTop: "6px" }}>
                Veri yükleniyor...
              </div>
            )}
            {eventsError && (
              <div
                style={{
                  fontSize: "11px",
                  marginTop: "6px",
                  color: "#f87171",
                }}
              >
                Event hatası: {eventsError}
              </div>
            )}
            {metaError && (
              <div
                style={{
                  fontSize: "11px",
                  marginTop: "2px",
                  color: "#f97316",
                }}
              >
                Backend hatası: {metaError}
              </div>
            )}
          </div>

          {/* ORTA: KONTROL PANELİ (alt alta her şey) */}
          <div
            style={{
              textAlign: "center",
              display: "flex",
              flexDirection: "column",
              gap: "12px",
              padding: "16px",
              background: "#111",
              borderRadius: "10px",
              border: "1px solid #333",
              minHeight: "100%",
            }}
          >
            {/* Tarih / Saat */}
            <div className="middle-card">
              <div className="middle-title">Tarih / Saat</div>
              <div>{now}</div>
            </div>

            {/* Kasada Kalan */}
            <div className="middle-card">
              <div className="middle-title">Kasada Kalan</div>
              <div>{kasaToplamiSui.toFixed(4)} SUI</div>
            </div>

            {/* Bağış Yap */}
            <button
              className="donate-btn"
              onClick={handleDonateToPool}
              disabled={!account}
            >
              Kasaya Bağış Yap (0.01 SUI)
            </button>

            {/* Cüzdan Durumu */}
            <button className="donate-btn" onClick={handleWalletInfo}>
              Cüzdan Durumu
            </button>

            {/* Cüzdan Bağlama */}
            <div style={{ display: "flex", justifyContent: "center" }}>
              <ConnectButton />
            </div>

            {/* Charity DApp Başlık */}
            {/* Charity DApp Başlık */}
<div
  style={{
    fontSize: "18px",
    fontWeight: 600,
    marginTop: "8px",
  }}
>
  Charity DApp
</div>

{/* Sekmeler: Bağış Paneli / Başvuru */}
<div
  style={{
    display: "flex",
    flexDirection: "column",
    gap: "8px",
    marginTop: "4px",
  }}
>
  <button
    type="button"
    onClick={() => setActiveView("dashboard")}
    style={{
      padding: "6px 10px",
      borderRadius: "999px",
      border: "1px solid #555",
      background: "#fff",
      color: "#000",
      cursor: "pointer",
    }}
  >
    Bağış Paneli
  </button>

  <button
    type="button"
    onClick={() => setActiveView("apply")}
    style={{
      padding: "6px 10px",
      borderRadius: "999px",
      border: "1px solid #555",
      background: "transparent",
      color: "#fff",
      cursor: "pointer",
    }}
  >
    Bağış Alma Başvurusu
  </button>
</div>

          </div>

          {/* SAĞ: İHTİYAÇ SAHİPLERİ TABLOSU */}
          <div style={{ minWidth: "320px" }}>
            <div className="grid-table recip-grid">
              <div className="cell cell-header">İhtiyaç Sahibi</div>
              <div className="cell cell-header cell-border-left">Stk1</div>
              <div className="cell cell-header cell-border-left">Stk2</div>
              <div className="cell cell-header cell-border-left">Stk3</div>
              <div className="cell cell-header cell-border-left">Stk4</div>
              <div className="cell cell-header cell-border-left">
                Durum / Kazanç
              </div>

              {recipientsToShow.map((r, i) => {
                const allOk = r.stk1 && r.stk2 && r.stk3 && r.stk4;
                return (
                  <React.Fragment key={i}>
                    <div className="cell cell-small">
                      {r.name ? (
                        <>
                          {r.name}
                          <br />
                          <span
                            style={{
                              fontSize: "10px",
                              opacity: 0.8,
                              wordBreak: "break-all",
                            }}
                          >
                            {r.address}
                          </span>
                        </>
                      ) : (
                        r.address
                      )}
                      <br />
                      {r.note && (
                        <span
                          style={{
                            fontSize: "10px",
                            opacity: 0.7,
                            display: "block",
                            marginTop: "2px",
                          }}
                        >
                          Not: {r.note}
                        </span>
                      )}
                    </div>
                    <div className="cell cell-small cell-border-left">
                      {r.stk1 ? "Onaylı" : "Onaylı değil"}
                    </div>
                    <div className="cell cell-small cell-border-left">
                      {r.stk2 ? "Onaylı" : "Onaylı değil"}
                    </div>
                    <div className="cell cell-small cell-border-left">
                      {r.stk3 ? "Onaylı" : "Onaylı değil"}
                    </div>
                    <div className="cell cell-small cell-border-left">
                      {r.stk4 ? "Onaylı" : "Onaylı değil"}
                    </div>
                    <div className="cell cell-small cell-border-left">
                      <div
                        style={{
                          fontSize: "11px",
                          marginBottom: "4px",
                          color: allOk ? "#4ade80" : "#fbbf24",
                        }}
                      >
                        {allOk
                          ? "Çekilişe uygun"
                          : "Eksik STK (çekilişe giremez)"}
                      </div>
                      <div style={{ fontSize: "10px", opacity: 0.8 }}>
                        Kazandığı toplam:{" "}
                        {(r.totalAmount / 1_000_000_000).toFixed(4)} SUI
                      </div>
                    </div>
                  </React.Fragment>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {activeView === "apply" && (
        <div
          style={{
            maxWidth: "800px",
            margin: "0 auto",
            padding: "16px",
            borderRadius: "12px",
            border: "1px solid #444",
            fontSize: "13px",
          }}
        >
          {/* Geri OK Butonu */}
<button
  onClick={() => setActiveView("dashboard")}
  style={{
    display: "flex",
    alignItems: "center",
    gap: "6px",
    background: "transparent",
    border: "none",
    color: "#fff",
    cursor: "pointer",
    fontSize: "14px",
    marginBottom: "12px",
  }}
>
  <span style={{ fontSize: "20px" }}>←</span> Ana Sayfa
</button>

          <h2 style={{ marginBottom: "8px", fontSize: "15px" }}>
            Bağış Alma Başvurusu
          </h2>
          <p style={{ marginBottom: "10px", opacity: 0.8 }}>
            Kendi cüzdan adresini, ismini ve STK durumunu beyan ederek sisteme
            başvuru bırak. Tüm STK&apos;ları onaylı olan başvurular çekilişe
            katılabilir. Çekiliş sonucu ve ödemeler blockchain üzerinde kayıt
            altına alınır.
          </p>

          <form onSubmit={handleRecipientApply}>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "8px 16px",
                marginBottom: "8px",
              }}
            >
              <div style={{ gridColumn: "1 / 3" }}>
                <label style={{ display: "block", marginBottom: "4px" }}>
                  Sui Cüzdan Adresin *
                </label>
                <input
                  type="text"
                  value={formAddress}
                  onChange={(e) => setFormAddress(e.target.value)}
                  placeholder="0x..."
                  style={{
                    width: "100%",
                    padding: "6px 8px",
                    borderRadius: "6px",
                    border: "1px solid #555",
                    background: "#111",
                    color: "#eee",
                    fontSize: "12px",
                  }}
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "4px" }}>
                  İsim / Takma Ad (isteğe bağlı)
                </label>
                <input
                  type="text"
                  value={formName}
                  onChange={(e) => setFormName(e.target.value)}
                  placeholder="Örn: Öğrenci, Depremzede, vs."
                  style={{
                    width: "100%",
                    padding: "6px 8px",
                    borderRadius: "6px",
                    border: "1px solid #555",
                    background: "#111",
                    color: "#eee",
                    fontSize: "12px",
                  }}
                />
              </div>

              <div>
                <label style={{ display: "block", marginBottom: "4px" }}>
                  Not / Belge Linki (opsiyonel)
                </label>
                <input
                  type="text"
                  value={formNote}
                  onChange={(e) => setFormNote(e.target.value)}
                  placeholder="Google Drive linki, açıklama vb."
                  style={{
                    width: "100%",
                    padding: "6px 8px",
                    borderRadius: "6px",
                    border: "1px solid #555",
                    background: "#111",
                    color: "#eee",
                    fontSize: "12px",
                  }}
                />
              </div>
            </div>

            <div
              style={{
                marginTop: "8px",
                marginBottom: "8px",
                display: "flex",
                flexWrap: "wrap",
                gap: "12px",
              }}
            >
              <span style={{ fontWeight: 500 }}>STK Beyanı:</span>
              <label
                style={{ display: "flex", alignItems: "center", gap: "4px" }}
              >
                <input
                  type="checkbox"
                  checked={formStk1}
                  onChange={(e) => setFormStk1(e.target.checked)}
                />
                <span>Stk1 onaylı</span>
              </label>
              <label
                style={{ display: "flex", alignItems: "center", gap: "4px" }}
              >
                <input
                  type="checkbox"
                  checked={formStk2}
                  onChange={(e) => setFormStk2(e.target.checked)}
                />
                <span>Stk2 onaylı</span>
              </label>
              <label
                style={{ display: "flex", alignItems: "center", gap: "4px" }}
              >
                <input
                  type="checkbox"
                  checked={formStk3}
                  onChange={(e) => setFormStk3(e.target.checked)}
                />
                <span>Stk3 onaylı</span>
              </label>
              <label
                style={{ display: "flex", alignItems: "center", gap: "4px" }}
              >
                <input
                  type="checkbox"
                  checked={formStk4}
                  onChange={(e) => setFormStk4(e.target.checked)}
                />
                <span>Stk4 onaylı</span>
              </label>
            </div>

            {formError && (
              <div
                style={{
                  color: "#f97373",
                  fontSize: "12px",
                  marginBottom: "6px",
                }}
              >
                {formError}
              </div>
            )}
            {formSuccess && (
              <div
                style={{
                  color: "#4ade80",
                  fontSize: "12px",
                  marginBottom: "6px",
                }}
              >
                {formSuccess}
              </div>
            )}

            <button
              type="submit"
              className="donate-btn"
              disabled={formSubmitting}
            >
              {formSubmitting ? "Gönderiliyor..." : "Başvuruyu Gönder"}
            </button>
          </form>
        </div>
      )}
    </div>
  );
};

export default App;
