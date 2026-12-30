# Değişiklik Kaydı

Her sürümde neyin değiştiği, en yeni üstte. Sürüm numarası `app.json`
içindeki `expo.version`'dır; yeni bir yetenek küçük sürümü, bir düzeltme yamayı,
senden bir şey yapmanı isteyen değişiklik büyük sürümü artırır.

Notlar kısa tutulur: ne değişti, tek cümle. Sebebi ve ölçümü commit'te.
`scripts/release-notes.mjs` bir bölümü etiketinin GitHub sürüm notuna çevirir;
bölümü olmayan sürüm yayımlanamaz.

## 0.6.0

### Minor Changes

- Uygulamanın işareti canlı: yaprakları hafifçe sallanıyor, dokununca ve eşitleme bitince karşılık veriyor. "Canlı zemin" kapalıyken duruyor.
- Dolabım'da ve ilaç sayfasında bir kutu önce kimin olduğunu ve nerede durduğunu söylüyor, solunda kişinin işareti var. Tarihi ve kalanı altında yazıyor.
- Son kullanma tarihi ayın son günüyse kutudaki gibi ay ve yılla yazılıyor: "SKT 03/2027". Dışa aktarılan dosya tam günü koruyor.
- Bildirimlerde ve geçmişte günler "Bugün", "Dün", "22 Aralık" diye yazıyor.
- Durum'da açılmamış, açık ve biten kutular üç kutucukta sayılıyor.
- Dolap boşken de Durum'da bildirimler ve kart düzeni, Dolabım'da İlaç Ekle yerinde duruyor.
- Elden Çıkarılacaklar her kutunun kişisini, yerini, kalanını ve kaç gün önce geçtiğini söylüyor.
- Alınacaklar'da "Alındı", Elden Çıkarılacaklar'da işlem düğmesi satırın sonunda yazıyla duruyor.
- Geçmiş'te her satırın solunda kişinin işareti var, ne olduğu kendi satırında.
- Durdurulan ve biten doz planları renkli birer etiketle gösteriliyor, favori ilaçta yıldız var.
- Seçtiğin PDF'in adı görünüyor.
- Kişinin adı, kişi sayfasının üstündeki kalemle değişiyor. Kendi adın yalnız Profil ve Varsayılanlar'da duruyor.
- Ayarlar'daki "Bekleyen Kayıtlar" satırı kaç kayıt olduğunu söylüyor.
- Kaydeden ve gönderen büyük düğmeler iş sürerken halkaya dönüşüyor, bitince yeniden açılıyor.

### Patch Changes

- Telefonda tema ya da renk paleti değişince ekran takılmıyor: bastığın anda daire açılıyor, sayfa altında değişip yumuşakça geliyor.
- Stok çubuğu yeşil, stok azalınca sarı.
- Ekleme sayfalarının hepsi aynı bitiyor: boydan boya Kaydet, altında Vazgeç.
- Açılıştaki çizim telefonda takılmadan akıyor.

## 0.5.0

### Minor Changes

- Uygulamanın işareti yeniden çizildi: simgesi, açılışı, girişteki ve ayarlardaki hâli yeni. Rengi her palette Amber. Açılışta yılan dala dolanıyor, çiçek açılıyor.
- Telefonda tema ya da renk paleti değişince yeni görünüm, bastığın kutudan daire gibi açılıyor.
- Bir satırı silmek ya da arşivlemek için kaydırınca işlemin rengi satırı boydan boya geçiyor, iş ondan sonra yapılıyor. Önceden parmağını kaldırdığın anda yapılıyordu.
- Açılan bir pencere kapanırken sönerek iniyor, arkadaki sayfa yerine yumuşakça geliyor. Önceden ikisi de bir anda değişiyordu.
- Tanıtım turunda adımlar yana kayarak geçiyor, pencere boy değiştirmiyor.
- Adını Ayarlar'dan ya da Profil ve Varsayılanlar'dan değiştirebiliyorsun. Hanendeki kişiler de yeni adını görüyor.
- Hatırlatmalar Ayarlar'da "Uygulama" başlığı altına geçti.
- Hesap Güvenliği'nde "Cihazlar" bölümü kalktı. Eşitleme kartı Ayarlar'da "Hesap ve Güvenlik" altında duruyor.

### Patch Changes

- Expo Go'da başka bir uygulamadan geçince ya da aynı uygulamaya yeniden girince arkadaki canlı zemin görünüyor. Önceden Expo Go tamamen kapatılana kadar düz renk kalıyordu.

## 0.4.0

### Minor Changes

- Ayarlar'da tema ve renk paleti, ekranın küçük resmini gösteren kutulardan seçiliyor. Paletler Adaçayı, Amber ve Petrol; Adaçayı'nın yeşili değişiyor, Servi kullanıyorsan uygulama Adaçayı ile açılıyor.
- Ekranların arkasına yavaşça hareket eden bir zemin geliyor, kartlar cam gibi görünüyor. Ayarlar'da "Canlı zemin" hareketi durduruyor, "Saydamlığı azalt" kartları düz renkle çiziyor.
- Yazılar büyüyor ve cihazın kendi yazı tipiyle gösteriliyor.
- Kutu, doz planı, belge, kişi, yer ve etiket soru sorulmadan siliniyor. Altta 6 saniye duran "Geri Al" silineni geri getiriyor.
- Hane silmek, haneden ayrılmak, üye çıkarmak ve hesap silmek için düğmeyi basılı tutman gerekiyor.
- Dolabında zaten olan bir kutuyu eklerken uyarı formun içinde yazıyor, ayrı bir soru açılmıyor.
- Kutunun açıldığı gün, belgenin tarihi ve doz planının başlangıcı ile bitişi takvimden seçiliyor. Önceden elle yazılıyordu.
- Kartları Düzenle'de kartların sırası sürüklenerek değişiyor.
- Kutu sayfasında önce kalan miktar ve "Kullan" düğmesi duruyor. Seri ve parti numarası yalnızca kayıtlıysa görünüyor.
- Alttaki çubukta seçilen her simge kendi hareketini yapıyor. Seçili sekmenin arkasındaki yuvarlak sekmenin adına göre genişliyor.
- E-posta alanı "@" yazınca gmail.com, hotmail.com, outlook.com ve icloud.com'u öneriyor.
- Düğmelerin, başlıkların ve menü satırlarının yazısında kelimeler büyük harfle başlıyor ("Giriş Yap", "Geri Bildirim").
- Durum kartlarındaki "Dolabım'da Gör" satırı yalnızca kartta gösterilen beş kutudan fazlası varken çıkıyor.
- İlaç sayfasında doz, form ve ruhsat sahibi yalnızca üstteki kartta yazıyor. Önceden alttaki listede bir kez daha yazıyordu.
- Geri Bildirim'de konular iki sütunda duruyor, bölüm adları başlık gibi büyük yazılıyor.
- Ayarlar'daki Yardım sayfası kalktı.

### Patch Changes

- Tema seçimi görünümü değiştirmediğinde (açık telefonda "Sistem"den "Açık"a) telefonda ekranın üstünde soluk bir örtü kalmıyor.
- Karekod tarayıcısı açılamazsa bunu söylüyor. Önceden hiçbir şey olmuyordu.
- Edge'de şifre alanında tek göz düğmesi var. Önceden tarayıcının kendi düğmesi de görünüyordu.
- Durum'daki "Son Kullanma Tarihi Yaklaşanlar", "Süresi Geçenler" ve "Açıldıktan Sonraki Süresi Dolanlar" kartları günü en yakın kutudan başlıyor. Önceden ada göre diziliyordu, beşten fazla kutuda en yakın olan görünmeyebiliyordu.
- Hane daveti hazırlanırken rol değiştirilemiyor. Önceden bağlantı, ekranda seçili görünenden başka bir rol taşıyabiliyordu.
- Haneye düzenleyici olarak katılan kişiden, ilk kez kutu ya da belge düzenlerken sağlık verisi için açık rıza isteniyor. Önceden istenmiyordu.
- Kaydet'e art arda basınca doz planı ya da belge iki kez kaydedilmiyor.
- Bir dozu cevaplarken çift dokunuşun ikincisi sayılmıyor. Önceden sıradaki ilaç da alındı yazılabiliyor ya da verilen cevap geri kalkabiliyordu.
- Birden fazla kutu birlikte değiştirilince ya da arşivlenince yazan kutu sayısı doğru. Önceden iki katı yazıyordu.
- Geniş ekranda Dolabım ve Rehber, Durum ve Ayarlar ile aynı hizada duruyor.

## 0.3.3

### Patch Changes

- "İlaç Adını Göster" kapatılınca, ilaç adını taşıyan hatırlatmalar ayar kaydedilmeden önce kaldırılıp adsız olarak yeniden kuruluyor. Düğmeye art arda dokununca son dokunuş geçerli oluyor. Kayıt başarısız olursa ekran kayıtlı ayarı yeniden gösteriyor.
- Kutu, kişi, belge ve ilaç ayrıntılarında bir alanı boşaltıp kaydedince alan artık siliniyor. Yanlış yazılan bir alerji ya da kronik hastalık acil durum kartından kaldırılabiliyor.
- Bir kutuyu katıldığın bir haneye taşıdıysan, yedeğin başka bir hesaba ya da internetsiz yeni bir cihaza artık tümüyle reddedilmeden geri yükleniyor.
- Ayarlar → Renk Paleti'nde Adaçayı yeniden listede. Başka bir palete geçen geri dönebiliyor.
- Eşitleme sürerken bir haneden ayrılınca ayrılma artık kaybolmuyor. Hane, sunucu ayrılmayı duyduktan sonra cihazdan kalkıyor.
- Silinen ya da kişisel dolaba taşınan bir kutunun fotoğrafını ev halkı artık göremiyor.
- "Bekleyen Kayıtlar"da vazgeçilen bir fotoğrafın satırındaki uyarı, uygulama yeniden açılmayı beklemeden kalkıyor.
- Oturum başka bir cihazdan kapatıldıktan hemen sonra yeniden giriş yapınca, cihazdaki temizlik artık yeni girişin kayıtlarını silmiyor.
- Oturum kapatılırken cihaz temizlenemezse hatırlatmalar artık silinmiyor, eşitleme kaldığı yerden sürüyor.
- Hatırlatmaları ya da oturumu kapatınca bildirim alanında duran hatırlatmalar da siliniyor.
- İnternet yokken şifre doğrulaması artık deneme sayılmıyor. Bağlantı gelince doğru şifre beklemeden kabul ediliyor.
- Hesabını sildikten ya da oturumun başka bir cihazdan kapatılmasından sonra, bu cihazda açılan bir sonraki hesap hatırlatma ve rehber tercihlerini artık devralmıyor.

## 0.3.2

### Patch Changes

- Uygulamanın iç düzeni ailedeki diğer uygulamalarla aynı yapıya getirildi; eşitleme, güvenlik ve veri testleri güçlendirildi. Kullanırken fark edilen bir değişiklik yok.

## 0.3.1

### Patch Changes

- Açılışta logo çizilirken görülen kısa takılma giderildi; ilk ekran artık çizim bittikten sonra hazırlanıyor.
- Expo SDK 58'in son düzeltme sürümleri kuruldu; web'de arkada kalan ekran artık dokunuş ve klavye odağı almıyor.
- Hanenin sahibi, yalnız seçilen kişilere gösterilen belgeleri de görebiliyor; bu belgeleri yine yalnız ekleyen ve seçilen kişiler değiştirebiliyor.
- Fiala'nın web bağlantısı bir mesajda paylaşılınca, logolu bir önizleme kartı görünüyor.

## 0.3.0

### Minor Changes

- Yeni "Geçmiş ve Raporlar" sayfası: hangi kutunun ne zaman eklendiği, kullanıldığı, düzenlendiği ve bittiği süzülerek görülüyor; SKT'si yaklaşan, geçen, bilgisi eksik kutular sayılıyor ve seçilen ilaçlar doktor ya da eczacıyla düz metin olarak paylaşılabiliyor.
- Bir belge hanenin tamamı yerine yalnız seçilen kişilere gösterilebiliyor.
- Yedek artık belgeleri ve fotoğrafları da içeriyor; başka bir hesabın yedeği de geri yüklenebiliyor.
- Görünüm yenilendi: renkli ikon kutuları, SKT durum etiketleri, kalan miktar çubuğu, Durum'da sayaçlar ve tek dokunuşla süzen düğmeler.

### Patch Changes

- Bulutun kalıcı olarak kabul etmediği bir fotoğraf ya da belge artık eşitlemeyi ve çıkışı bekletmiyor; "Bekleyen Kayıtlar"da görünüyor.
- Hesap silindikten sonra başka bir cihazın yüklediği fotoğraf ve belgeler de buluttan en geç bir gün içinde siliniyor.
- Ekran okuyucu ve tablet düzeni bütün sayfalarda tarandı; bulunan sorun yok, tarama her sürümde yineleniyor.

## 0.2.3

### Patch Changes

- Bu cihazda başka bir hesabın gönderilmemiş kayıtları dururken yeni hesapla giriş yapılınca artık ne silineceği söylenip soruluyor; onaylanırsa giriş yapılıyor. Eskiden o hesap geri gelemiyorsa cihaz kilitli kalıyordu.
- Güncellemeden sonra bekleyen kayıtlar yeniden gönderilirken, o sırada başka cihazda yapılmış daha yeni değişikliğin üstüne artık yazılmıyor.

## 0.2.2

### Patch Changes

- Çıkış yaparken sunucunun kabul etmediği kayıtlar ile henüz yüklenmemiş fotoğraf ve belgeler için de önce soruluyor; eskiden sorulmadan siliniyorlardı.
- Çıkıştan önce bekleyen fotoğraf ve belgeler de gönderiliyor.
- Hesap dondurulamayınca çıkan uyarı, gönderilemeyen kayıtların Ayarlar'da nerede görüleceğini de söylüyor.

## 0.2.1

### Patch Changes

- Silinen ya da taşınan kutunun değişiklik geçmişi de siliniyor ve içindeki not, takma ad ve seri buluttan kalkıyor; geri alma geçmişi kutuyla birlikte getiriyor.
- Silinen bir saklama yerinin adı buluttan da siliniyor.
- "Doz hatırlatmaları duracak" bildirimi yalnız haftadan uzun süren bir plan varken geliyor; hafta içinde biten plan sessizce bitiyor.
- İlacı başka cihazda silinmiş bir kutu başka dolaba taşınmıyor; önceden adsız bir ilaç oluşup senkronda takılıyordu.

## 0.2.0

### Minor Changes

- İlaç dolabı: kutuyu karekodla, barkodla, TİTCK listesinden ya da elle eklersin; kimin olduğu, yeri, son kullanma tarihi ve kalan miktarı tutulur, süresi yaklaşan ve azalan Durum'da sayılır.
- Hane: dolabı davetle evdekilerle paylaşırsın; kimin neyi değiştirdiği yazar, değişiklik öteki telefona anında düşer.
- Reçete, tahlil, epikriz ve doktor notu dosyasıyla saklanır; kişi başına doz planı alındı, atlandı ya da ertelendi diye kaydedilir.
- Rehber: TİTCK listesindeki ilaçlar, prospektüsleri bölüm bölüm, iki ilacın karşılaştırması ve yakındaki eczaneler.
- Dolabı dışa aktarır, yedekler ve geri yüklersin (Ayarlar → Veri ve Gizlilik).
- Kişiye alerjilerini ve kronik hastalıklarını yazarsın; kişinin sayfasından açılan acil durum kartı bunları ve şu an aldığı ilaçları büyük yazıyla gösterir ve paylaşır.
- Aynı etken maddeden bir ilaç o kişide zaten varken yenisini eklersen uyarır.
- Süresi geçen ilacın nasıl atılacağı, Sıfır Atık kılavuzuyla birlikte, kutunun ve "Atılacaklar"ın sayfasında.

### Patch Changes

- Durum sadeleşti: "Evde var mı?" araması kalktı (Dolabım'da aynısı var); ilk açılışta yalnız süresi geçenler, yaklaşanlar, dozlar ve listeler görünür, öteki kartlar "Kartları Düzenle"de.
- İlacın sayfası kutularıyla açılır; etiket, fotoğraf ve bilgiler "Düzenle"nin altında.
- Her dozda iki düğme var, Aldım ve Atladım; erteleme ve "kaçırdım" "…" altında.
- Fiala'nın kendi rengi Adaçayı varsayılan palet oldu; işaret seçtiğin palete göre renk alır.
- Sunucu bir fotoğrafı ya da belgeyi kabul etmezse sessiz kalmıyor, o kaydın üstünde söylüyor.
- Doz hatırlatmaları biteceği zaman, uygulamayı bir kez açmanı hatırlatan bir bildirim geliyor.
- Silinen ya da sıfırlanan bir kaydın içeriği sunucuda da siliniyor; geriye yalnız eşitlemenin gerektirdiği işaret kalıyor.

## 0.1.0

### Minor Changes

- İlk iskelet: açılış işareti, giriş ve hesap güvenliği, ayarlar, eşitleme, geri bildirim ve aydınlatma metni var; uygulamanın kendi özelliği henüz yok.
