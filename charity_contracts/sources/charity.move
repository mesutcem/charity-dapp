module charity_contracts::charity {
    use sui::sui::SUI;
    use sui::coin;
    use sui::event;
    use sui::tx_context;
    use sui::object;
    use sui::transfer;

    /// Zincirdeki kasa objesi: içindeki vault'ta SUI coin birikir.
    public struct Treasury has key {
        id: object::UID,
        vault: coin::Coin<SUI>,
    }

    /// Kasaya yapılan bağış event'i
    public struct DonationEvent has copy, drop, store {
        donor: address,
        amount: u64,
    }

    /// Kasadan kazanana yapılan ödeme event'i
    public struct PayoutEvent has copy, drop, store {
        admin: address,
        winner: address,
        amount: u64,
    }

    /// Kasa objesini oluşturup share eden kurulum fonksiyonu.
    /// DİKKAT: Move 2024'te 'init' fonksiyonları:
    /// - 'entry' OLAMAZ
    /// - 'public' OLAMAZ
    /// - ilk publish sırasında otomatik çağrılır.
    fun init(ctx: &mut tx_context::TxContext) {
        // 0 SUI içeren coin oluştur
        let zero = coin::zero<SUI>(ctx);

        let treasury = Treasury {
            id: object::new(ctx),
            vault: zero,
        };

        // Shared object yap ki herkes bağış yapabilsin
        transfer::share_object(treasury);
    }

    /// Kasaya bağış fonksiyonu.
    /// - treasury: shared kasa objesi
    /// - coin_in: bağışlanan coin
    public entry fun donate_to_pool(
        treasury: &mut Treasury,
        coin_in: coin::Coin<SUI>,
        ctx: &mut tx_context::TxContext,
    ) {
        let donor = tx_context::sender(ctx);
        let amount = coin::value(&coin_in);

        // Kim ne kadar bağışladı → event
        event::emit(DonationEvent { donor, amount });

        // Gelen coin'i kasadaki vault ile birleştir
        coin::join(&mut treasury.vault, coin_in);
    }

    /// Kasadaki TÜM coin'i kazanana gönderen fonksiyon.
    /// Auto-lottery backend bu fonksiyonu çağıracak.
    public entry fun payout_all(
        treasury: &mut Treasury,
        winner: address,
        ctx: &mut tx_context::TxContext,
    ) {
        let admin = tx_context::sender(ctx);

        // Kasanın toplam miktarını oku
        let total = coin::value(&treasury.vault);

        // Kasadaki coin'den 'total' kadar ayır.
        // Sürümünde coin::split 3 argüman istiyor: (&mut Coin, amount, &mut TxContext)
        let coin_out = coin::split(&mut treasury.vault, total, ctx);

        // Event: kim, kime, ne kadar dağıttı
        event::emit(PayoutEvent {
            admin,
            winner,
            amount: total,
        });

        // Coin'i kazanana gönder
        transfer::public_transfer(coin_out, winner);
    }
}
