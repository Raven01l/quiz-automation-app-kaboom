// "Yenilikler" (what's new): one entry per version, newest first.
// Week-11 suggestion from the professor: show users what changed in each update.
export const CHANGELOG = [
  {
    version: '1.3.0',
    week: 13,
    tr: [
      'Zorluğa göre puan: zor sorular daha çok puan kazandırır (Kolay ×1, Orta ×1,25, Zor ×1,5). Sorunun zorluğu ekranda görünür.',
      'Düello odaları artık 2–6 kişilik: odayı kuran kapasiteyi seçer.',
      'Oda görünürlüğü: özel (sadece kodla) ya da herkese açık. Açık odalar "Odaya Katıl" ekranında listelenir.',
      'Liderlik tablosu: Skorlar ekranında tüm oyuncuların en iyi skorları, genel ve kategori kategori. İsimler gizlilik ayarına göre maskelenir.',
    ],
    en: [
      'Points by difficulty: harder questions earn more (Easy ×1, Medium ×1.25, Hard ×1.5). Each question shows its difficulty.',
      'Duel rooms now hold 2–6 players: the host picks the room size.',
      'Room visibility: private (code only) or public. Public rooms are listed on the "Join Room" screen.',
      'Leaderboard: the Scores screen shows every player\'s best scores, overall and per category. Names are masked by each player\'s privacy setting.',
    ],
  },
  {
    version: '1.2.0',
    week: 12,
    tr: [
      'Aynı cihazda düello: tek telefonda iki kişi, iki ayrı hesapla sırayla oynar; puanlar iki hesaba da kaydedilir.',
      'Profil fotoğrafı: istersen kendi fotoğrafını ekle, istemezsen otomatik avatar kalır.',
      'Güvenlik: hatalı şifre denemeleri artık hesabı değil sadece o cihazı bekletir; hesabın sahibi şifresini e-postayla sıfırlayıp her zaman girebilir.',
      'Şifremi unuttum: e-postaya gelen 60 dakika geçerli, tek kullanımlık bağlantıyla yeni şifre. Yeni şifre son 5 şifrenden biriyse veya kurallara uymuyorsa, girişte uygulama yenisini ister.',
      'Gizlilik: e-posta adresleri ekranda maskeli gösterilir (ör. pa*****@gmail.com).',
      'Kayıtta Ad ve Soyad artık ayrı alanlar; profilden de düzenlenebilir.',
      'Bu "Yenilikler" ekranı.',
    ],
    en: [
      'Same-device duel: two people take turns on one phone with their own accounts; both scores are saved.',
      'Profile photo: add your own picture if you like, or keep the automatic avatar.',
      'Security: wrong passwords now pause only that device, not the account; the owner can always reset the password by email and get in.',
      'Forgot password: set a new one with a one-time email link valid for 60 minutes. If it is one of your last 5 passwords or breaks the rules, the app asks for another one when you sign in.',
      'Privacy: email addresses are masked on screen (e.g. pa*****@gmail.com).',
      'Sign-up now has separate First name and Surname fields; you can edit them in your profile.',
      'This "What\'s New" screen.',
    ],
  },
  {
    version: '1.1.0',
    week: 8,
    tr: [
      'Şifre değiştirme e-posta doğrulamalı: 60 dakika geçerli tek kullanımlık bağlantı.',
      'Son 5 şifre tekrar kullanılamaz (ISO 27002).',
      '1.000 yeni soru: toplam 1.126 soru.',
      'Web sürümü (kaboom-a3e47.web.app) ve Android APK.',
    ],
    en: [
      'Password changes are verified by email: a one-time link valid for 60 minutes.',
      'The last 5 passwords can\'t be reused (ISO 27002).',
      '1,000 new questions: 1,126 in total.',
      'Web version (kaboom-a3e47.web.app) and an Android APK.',
    ],
  },
  {
    version: '1.0.0',
    week: 7,
    tr: [
      'Canlı düello: oda koduyla iki telefonda aynı anda yarış.',
      'Soru öner: kullanıcılar soru gönderir, yönetici onaylar.',
      '6 kategori ("Bilim ve Doğa" birleşti).',
      'KVKK: maskelenmiş isim, onay metni, hesap silme ve tatil modu.',
      'Firebase ile hesaplar ve bulutta kayıt.',
    ],
    en: [
      'Live duels: race on two phones at once with a room code.',
      'Suggest questions: players send them in and an admin approves them.',
      '6 categories ("Science & Nature" merged).',
      'Privacy (KVKK): masked names, consent, account deletion and holiday mode.',
      'Accounts and cloud saving with Firebase.',
    ],
  },
];
