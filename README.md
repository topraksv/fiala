<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/horizontal-dark.png">
  <img src="assets/brand/horizontal-light.png" alt="Fiala" width="420">
</picture>

### Evin ilaç dolabı — kimin, nerede, ne zamana kadar.

**Evdeki kutular, kimin oldukları, son kullanma tarihleri ve stokları;**
**dozlar, reçeteler ve TİTCK listesinden bir ilaç rehberi.**

*A local-first medicine cabinet for a household: the boxes at home, whose they
are, their expiry and stock, dose plans, prescriptions, and a guide over
TİTCK's list with OpenStreetMap's pharmacies. iOS, Android and the web from one
codebase.*

<a href="https://topraksv.github.io/fiala/"><img alt="Fiala'yı aç" src="https://img.shields.io/badge/Fiala'yı_aç-4B6A45?style=for-the-badge&logo=expo&logoColor=white"></a>

[![ci](https://github.com/topraksv/fiala/actions/workflows/ci.yml/badge.svg)](https://github.com/topraksv/fiala/actions/workflows/ci.yml)
[![sürüm](https://img.shields.io/github/v/release/topraksv/fiala?label=s%C3%BCr%C3%BCm&color=4B6A45)](https://github.com/topraksv/fiala/releases)
[![Expo SDK 58](https://img.shields.io/badge/Expo-SDK%2058-0F0F0D?logo=expo&logoColor=white)](https://docs.expo.dev/versions/v58.0.0/)
[![Node 22](https://img.shields.io/badge/Node-22-0F0F0D?logo=nodedotjs&logoColor=5FA04E)](#geliştirici-kurulumu)
[![Proprietary](https://img.shields.io/badge/license-proprietary-4B6A45)](LICENSE)

<br>

<p>
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/m-status-dark.png"><img src="assets/screenshots/m-status-light.png" alt="Durum: dolaptaki ilaç ve kutu sayısı, bugünün dozları, son kullanma tarihi yaklaşanlar" width="228"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/m-cabinet-dark.png"><img src="assets/screenshots/m-cabinet-light.png" alt="Dolabım: ilaçlar kutularıyla, son kullanma tarihleri ve yaklaşanların uyarısıyla" width="228"></picture>
  <picture><source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/m-compare-dark.png"><img src="assets/screenshots/m-compare-light.png" alt="Rehber: TİTCK listesinden iki ilacın yan yana karşılaştırması" width="228"></picture>
</p>

<sub>Ekran görüntüleri gerçek uygulamadan, tamamı örnek verilerle alındı. Sistem temanıza göre açık/koyu görünür.</sub>

</div>

---

## Fiala ne yapar?

Evdeki ilaçlar bir dolapta, bir çekmecede, bir çantada durur — ta ki birinin
süresi geçene, aynı ilaç ikinci kez alınana ya da gece "bunu kim içiyordu?"
sorusu sorulana kadar. Fiala dolabı evin ortak kaydına çevirir.

Üç cümlede:

- **Ekler.** Kutunun karekodu ya da barkodu ürünü, seriyi, partiyi ve son
  kullanma tarihini doldurur; okunmayanı TİTCK listesinden ya da elle eklersin.
- **İzler.** Son kullanma, açıldıktan sonraki süre ve azalan stok Durum'da
  sayılır; zamanı gelince telefon hatırlatır.
- **Hatırlatır.** Kişi başına doz planı; alındı, atlandı, ertelendi olarak
  kaydedilir, istersen kutudan düşer.

Fiala bir hesapla kullanılır. Kayıtlar yine de **önce cihazda** durur; bulut,
cihazların ve evdekilerin arasını eşitlemek içindir, çalışmanın şartı değil.

---

## İş başında

<table>
<tr>
<td align="center" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/m-emergency-dark.png"><img src="assets/screenshots/m-emergency-light.png" alt="Acil durum kartı: bir kişinin alerjileri, kronik durumları ve düzenli kullandığı ilaçlar" width="215"></picture></td>
<td align="center" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/m-doses-dark.png"><img src="assets/screenshots/m-doses-light.png" alt="Doz Takvimi: haftanın günleri, kişiler ve bugünün dozları Aldım ve Atladım düğmeleriyle" width="215"></picture></td>
<td align="center" width="33%"><picture><source media="(prefers-color-scheme: dark)" srcset="assets/screenshots/m-product-dark.png"><img src="assets/screenshots/m-product-light.png" alt="Bir ilaç: kalan miktar ve kutuları, doz planları ve belgeleri" width="215"></picture></td>
</tr>
<tr>
<td align="center"><b>Acil durumda</b><br><sub>Alerjiler, kronik durumlar ve düzenli kullanılan ilaçlar büyük yazıyla; tek dokunuşla paylaşılır.</sub></td>
<td align="center"><b>Doz zamanı</b><br><sub>Kişi başına plan; her doz Aldım ya da Atladım, gerisi "…" altında. Telefon zamanında hatırlatır.</sub></td>
<td align="center"><b>Bir ilacın hepsi</b><br><sub>Kaç kutu, ne kadar kaldı, ne zamana kadar; dozları ve reçeteleri aynı sayfada.</sub></td>
</tr>
</table>

---

## Nereye bakacaksın?

| İhtiyacın | Gideceğin yer | Bulacakların |
|---|---|---|
| **Neye dikkat etmeliyim?** | **Durum** | Süresi yaklaşan ve geçenler, azalan stok, bugünün dozları; kartlar sıralanır ve gizlenir |
| **Evde ne var?** | **Dolabım** | Ürününe göre gruplu kutular, kart ya da liste; arama, sıralama ve süzgeçler |
| **Yeni kutu** | **Dolabım → Ekle** | Karekod, barkod, TİTCK araması ya da elle; aynı kutu ikinci kez eklenince uyarır |
| **Bir ilacı tanımak** | **Rehber** | TİTCK listesinde arama, etkin madde ve ATC grubu, KÜB/KT bağlantısı, evdeki kutuları |
| **Yakında eczane** | **Rehber → Eczaneler** | Yakınımdakiler ya da il ve ilçe; telefonda harita, arama, yol tarifi; nöbetçi eczane e-Devlet'te |
| **Doz takibi** | **Durum → Doz Takvimi** | Kişi başına plan, takvim ve hatırlatma |
| **Reçeteler** | **Dolabım → Belgeler** | Fotoğraf ya da PDF; ilaçlara ve kutulara bağlanır, hanenin tamamına ya da seçilen kişilere gösterilir |
| **Acil durumda** | **Dolabım → Kişileri Düzenle → kişi** | Alerjiler, kronik hastalıklar ve şu an alınan ilaçlar; acil durum kartı büyük yazıyla gösterir ve paylaşır |
| **Süresi geçenler** | **Durum → Atılacaklar** | Atılacak kutular ve nasıl atılacakları, Sıfır Atık kılavuzuyla |
| **Ne oldu, ne kaldı?** | **Durum → Geçmiş ve Raporlar** | Hangi kutu ne zaman eklendi, kullanıldı, bitti; SKT'si yaklaşan ve bilgisi eksik kutuların sayısı; doktora ya da eczacıya gidecek ilaç listesi |
| **Evdekilerle paylaşmak** | **Ayarlar → Hane** | Davet bağlantısı ya da kodu: yönetici, düzenleyen ya da yalnız gören |
| **Yedek** | **Ayarlar → Veri ve Gizlilik** | Excel'e aktarma, belgeler ve fotoğraflar dahil yedekleme ve geri yükleme, belgeleri kimin açabildiği |
| **Hesap** | **Ayarlar → Hesap güvenliği** | E-posta, şifre, veri sıfırlama, dondurma ve silme |

---

## Neden cihazda?

Her yazma önce cihazdaki SQLite veritabanına iner — veri satırı ve outbox kaydı
**tek transaction** içinde. Uygulama çevrimdışıyken eksiksiz çalışır; bağlantı
geldiğinde outbox Supabase'e gönderilir, hanenin değişiklikleri canlı kanaldan
gelir.

- **Silme geri alınabilir.** Silmeler tombstone'dur, cihazlar arasında tutarlı
  kalır; tombstone içerik taşımaz, yazılan her şey sunucuda da boşaltılır.
- **Bozuk satır kuyruğu tıkamaz.** Reddedilen kayıt karantinaya alınır ve ne
  olduğu Ayarlar'da yazılır; ötekiler gitmeye devam eder.
- **Konum telefondan çıkmaz.** Yakındaki eczaneler için sunucuya bir
  kilometrelik ızgaraya yuvarlanmış bir alan gider, kişinin yeri gitmez.

---

## Platformlar

| Platform | Nasıl açılır | Durum |
|---|---|---|
| **Web** | [topraksv.github.io/fiala](https://topraksv.github.io/fiala/) | `main`'e yapılan push web yüzeyine dokunduğunda otomatik yayımlanır; web'de harita yok, liste ve dış bağlantılar var |
| **iOS / Android** | Expo Go → EAS `preview` update'i | **Fiziksel cihaz kabulü henüz yapılmadı.** Tarayıcı testleri native SQLite, kamera, bildirim, konum ve haritayı kanıtlamaz |

Telefonlar uygulamayı Expo Go'da açar; development client yok ve mobil kullanım
Expo Go'nun SDK 58 ile sunduğu native kütüphanelerle sınırlı. Her sürümün ne
getirdiği [CHANGELOG.md](CHANGELOG.md) içinde.

---

## Tasarım

Fiala, Helix ve Gital ile aynı tasarım dilini taşır: aynı bileşenler, aynı
ölçüler, aynı üç palet.

- **İşaret:** çiçek açmış bir dala dolanan yılan. Uygulama açılırken çizilir.
- **Palet:** Adaçayı (gri yeşil), Amber (pişmiş toprak), Petrol (mineral mavi).
  Fiala Adaçayı ile açılır, Ayarlar'dan anında değişir.
- **Zemin yaşar.** Ekranların arkasında yavaşça hareket eden bir renk zemini var,
  kartlar üstünde cam gibi durur. Ayarlar'dan hareketi durdurulur, saydamlığı
  kapatılır.
- **Hareket öğededir;** hareket azaltma tercihi hepsini durdurur.
- **Erişilebilirlik ölçülür.** Metin kontrastı iki temada da hesaplanır; her
  dokunma hedefi en az 44 nokta; büyük yazıda kutular sütun bırakır, harf
  bölmez.

---

## Gizlilik ve güvenlik

- **Özel nitelikli veri:** ilaç ve sağlık kaydı KVKK'da özel nitelikli kişisel
  veridir; ilk kutu, aydınlatma metninden ayrı bir açık rıza ister.
- **Yetki sunucudadır:** her tablo RLS ile korunur; bir haneyi yalnız üyeleri
  görür, istemci kontrolü yetki sayılmaz.
- **Anahtarlar:** istemci yalnız publishable anon anahtarı taşır.
- **Dış istekler:** ilaç listesi TİTCK'in, eczaneler OpenStreetMap'in verisidir
  ve Fiala'nın sunucusundan okunur; KÜB/KT, nöbetçi eczane ve harita bağlantıları
  kendi sitelerinde açılır. Kime ne gittiği uygulama içindeki Aydınlatma
  Metni'nde, alıcısıyla birlikte yazılı.
- **Giriş kaydı** cihazın adını tutar (iPhone · Safari), konumunu tutmaz.

---

## Geliştirici kurulumu

> **Node 22 zorunlu** (`.nvmrc`) — Expo SDK 58'in derleyip test ettiği sürüm.

```bash
git clone https://github.com/topraksv/fiala.git
cd fiala
npm ci
cp .env.example .env             # boş bırakılırsa: yerel-yalnız geliştirme derlemesi

npm run web                      # tarayıcıda aç
npx expo start --tunnel --clear  # Expo Go
```

### Kalite kapısı

```bash
npm run verify        # typecheck + dosya başına kapsama eşikli Vitest + lint ve boyut cırcırı
npm run test:e2e      # Playwright: tarayıcı senaryoları
npm run verify:full   # + production export, bundle bütçesi, tüm Playwright
```

`lint-baseline.json` her lint kuralının kaç kez tetiklendiğini kaydeder ve daha
sık tetiklenmesi push'u düşürür. `mutation-baseline.json` kapsamdaki her
dosyanın mutasyon puanını tutar; düşemez.

### Kod haritası

| Klasör | Sorumluluk |
|---|---|
| `src/app/` | Expo Router rotaları ve ekran orkestrasyonu. Yaprak katman: kimse rotaları import etmez |
| `src/domain/` | Saf kurallar. React'sız, testlenebilir |
| `src/data/` | Kalıcılık cephesi ve canlı sorgu hook'ları |
| `src/db/` | Şema, migration'lar, atomik yazma katmanı |
| `src/sync/` | Outbox, birleştirme politikası, karantina |
| `src/kit/` | Ailedeki uygulamaların ortak kodu (oturum, eşitleme, veritabanı, tasarım ilkelleri). Elle değişmez, ortak kaynaktan gelir |
| `src/parts/` | Uygulamanın ortak koda verdiği kendi parçaları |
| `src/services/` | Yan etkili entegrasyonlar: geri bildirim, paylaşım, cihaz deposu, Rehber |
| `src/ui/` | Tasarım sistemi ilkelleri ve tokenlar |
| `src/i18n/` | Arayüzdeki her metin |
| `supabase/` | Sunucu migration'ları, RLS testleri (pgTAP), geri bildirim fonksiyonu; katalog ve eczaneler `catalogue.yml` ile haftalık yüklenir |
| `tests/<katman>/`, `e2e/` | Birim ve sözleşme testleri kaynağın katman adıyla; tarayıcı senaryoları |

Bağımlılık yönü `app → data → db` ve `app → domain`.

---

## Lisans / License

**Proprietary — all rights reserved.** © 2026 Ömer Toprak Şavlı.

Kaynak; şeffaflık ve inceleme için görünürdür, açık kaynak değildir. Yazılı izin
olmadan çalıştırma, kopyalama, değiştirme, dağıtma veya ticari kullanım hakkı
vermez. Tam koşullar [LICENSE](LICENSE) içinde.
