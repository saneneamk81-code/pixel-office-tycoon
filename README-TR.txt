PIXEL OFFICE TYCOON — HESAP SİSTEMİ

Bu paket; oyunun HTML dosyasını, AdSense kodunu, ads.txt dosyasını,
sunucu fonksiyonunu ve Netlify Database için SQL migration dosyasını içerir.

ÖNEMLİ: Eski tek dosyalı HTML sürümünün aksine gerçek hesap sistemi vardır.
Netlify Drop'a sadece public/index.html yüklemek yeterli değildir.
Tüm proje Netlify'a Functions ve Database ile deploy edilmelidir.
Netlify Database kredi bazlı planlarda kullanılabilir; veritabanı ve
fonksiyonların kullanımı kredi tüketebilir. Planını ve limitlerini kontrol et.

KOLAY GITHUB YÖNTEMİ
1. ZIP'i bir klasöre çıkar.
2. GitHub'da yeni bir repository oluştur. Klasörün içindeki public,
   netlify, tests, package.json, package-lock.json, netlify.toml ve .gitignore
   dosyalarını/repo kökünü eksiksiz yükle.
3. Netlify'da yeni proje için Import an existing project seçip repoyu bağla.
   Mevcut sitenin URL'sini korumak istiyorsan yeni proje açmak yerine mevcut
   projenin repository bağlantı ayarlarından bu repoyu bağla.
4. Publish directory: public. Functions directory: netlify/functions.
   Build command gerekli değil; bağımlılıklar package.json'dan kurulur.
5. Deploy logunda Functions ve Database migration adımlarının başarılı
   olduğunu kontrol et. Ardından HTTPS site adresinde Sign up yaparak test et.

WINDOWS / KOMUT SATIRI YÖNTEMİ (mevcut siteyi korumak için)
Node.js 22.12+ veya 24 LTS kur. ZIP'i açtığın klasörde terminal aç.
Komutları tek tek çalıştır:
    npm ci
    npm test
    npx netlify-cli@latest login
    npx netlify-cli@latest link
Link aşamasında doğru mevcut Netlify projesini seç.
    npx netlify-cli@latest deploy --build
Önizlemede test hesabı oluşturup giriş ve manuel kaydı dene.
Önizleme veritabanı üretimden ayrıdır; önizleme linkini herkese dağıtma.
    npx netlify-cli@latest deploy --build --prod
Bu son komut mevcut siteyi yayınlar. Üretime geçtikten sonra yeniden test et.
Git bağlantılı bir projede daha sonraki Git push'ı manuel yayını değiştirebilir;
bu durumda Git yöntemi daha uygun. .netlify ve .env dosyalarını paylaşma.
Deploy hatası olursa logu incele; eski statik sürümü silmen gerekmez.

HESAP VE KAYIT
- Kullanıcı adı benzersiz, 3–24 karakter. E-posta yok.
- Şifre en az 8 karakter. Şifre düz metin olarak değil, rastgele tuzlu scrypt
  özeti olarak saklanır. Bir hesap için bir etkin oturum vardır.
- Oyun açıkken her 5 dakikada sunucuya kayıt. Save butonu manuel kayıt;
  sekme kapanırken mümkünse ek kayıt. Çıkış yaparken önce kaydetme denenir.
- İnternet hatalarında kayıt başarısızsa kullanıcı uyarılır. Bağlantı
  kopmuşken veya çıkış sırasında son kaydedilmemiş ilerleme kaybolabilir.
- Eski yerel oyun kaydı varsa yeni hesaba aktarım için izin sorulur.
  Eski tarayıcı kaydı silinmez. Ayarlardaki Copy/Load korunmuştur.
- E-posta olmadığından otomatik şifre kurtarma yoktur.
- Bu tek oyunculu oyunda yedekleme/import hâlâ vardır; hesap sistemi
  oyuncunun tarayıcıdaki oyun verisini değiştirmesini engelleyen anti-cheat değildir.
- Önceki reklam entegrasyonu korunmuştur. Canlı reklam için AdSense/H5 Games Ads
  onayı ve gereken gizlilik/izin ayarları ayrıca gerekir.

Yerel doğrulama: npm ci ve npm test; testler izole yerel veritabanında çalışır.
Netlify yayınlama işlemi bu paketin dışında gerçekleşir.
