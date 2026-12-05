# Aturan Sistem Desain Editorial, Tipografi & Animasi (Anti-AI Slop)

## 1. Identitas Visual & Larangan AI Slop
- **Arah Estetika:** Publikasi Riset Finansial Institusional & *Scroll-Driven Storytelling* (terinspirasi dari esai pasar keuangan Bloomberg, Stripe Press, dan tata letak editorial modern).
- **Pola yang Dilarang Keras:**
  - DILARANG menggunakan gradasi warna AI klise (ungu-biru-cyan), garis tepi neon menyala, atau efek *glassmorphism* mengambang yang berlebihan.
  - DILARANG menggunakan susunan 3 kartu simetris yang berisi ikon generik di dalam lingkaran berwarna.
  - DILARANG menulis teks pemasaran basa-basi ("Merevolusi masa depan AI", "Membuka potensi data"). Gunakan metrik teknis asli dari proyek ini: IHSG (`^JKSE`), `USD/IDR`, IndoBERT ONNX INT8 (`92,16%` Val Accuracy, `119,5 MB`, latensi CPU `73,33 ms`), serta LightGBM 4-Fold CV (`0,7129` Out-of-Fold ROC-AUC).
- **Hierarki Warna & Permukaan:**
  - Halaman *storytelling* (`/`) menggunakan transisi kontras tinggi dari bagian *hero* gelap ke bagian konten terang bersih (`#090D16` menuju `#F8FAFC` dengan garis pemisah tipis `1px solid #E2E8F0`).
  - Halaman *dashboard* (`/dashboard`) menggunakan latar terang bersih yang fokus pada keterbacaan data (`#F8FAFC` kanvas, `#FFFFFF` kartu, serta warna semantik hanya untuk indikator status: hijau emerald untuk `Normal`, kuning amber untuk `Waspada`, dan merah rose untuk `Siaga Gejolak`).

## 2. Sistem Tipografi & Angka (Inter Tight + Inter + Instrument Serif)
- **Pemuatan Font (`next/font/google` di `src/app/layout.tsx`):**
  - **`Inter_Tight`** (`weight: ["400", "500", "600", "700"]`, variabel CSS `--font-display`): Digunakan untuk seluruh judul utama (`h1`, `h2`, `h3`) dan angka KPI besar dengan *letter-spacing* rapat (`-0.03em` s/d `-0.035em`).
  - **`Inter`** (`weight: ["400", "500", "600"]`, variabel CSS `--font-body`): Digunakan sebagai font utama seluruh antarmuka, label navigasi, badge telemetri, dan paragraf tubuh.
  - **`Instrument_Serif`** (`weight: "400"`, `style: "italic"`, variabel CSS `--font-italic`): Digunakan khusus sebagai aksen editorial miring (`<em>`) hanya pada satu kata kunci penekanan di judul utama hero section (misalnya kata *"Multimodal"*), jangan digunakan secara berlebihan di tempat lain.
- **Keselarasan Angka (`tabular-nums`):**
  - Terapkan `font-variant-numeric: tabular-nums` (class Tailwind `tabular-nums`) pada seluruh angka harga indeks (`^JKSE`), kurs `USD/IDR`, stempel waktu, persentase probabilitas, dan telemetri latensi model agar kolom angka sejajar presisi tanpa perlu mengganti jenis font ke monospace.

## 3. Arsitektur Smooth Scroll & Animasi (Lenis + GSAP + Motion)
- **Lenis (`lenis`):**
  - Bungkus tata letak utama (*root layout*) menggunakan komponen klien `SmoothScrollProvider` (`lerp: 0.08`, `smoothWheel: true`) yang disinkronkan langsung dengan `ScrollTrigger.update` milik GSAP melalui `gsap.ticker` (`gsap.ticker.lagSmoothing(0)`).
- **GSAP + ScrollTrigger (`gsap`):**
  - Selalu bungkus inisialisasi animasi di dalam `gsap.context()` pada `useLayoutEffect` / `useEffect` dan bersihkan melalui `return () => ctx.revert()`.
  - Gunakan `ScrollTrigger` untuk: (a) efek *parallax* halus pada latar gambar hero (`yPercent: 12`), (b) bagian *scrollytelling* 3 babak dengan panel visual menempel (*pinned split-screen*) untuk `isi-1.jpg`, `isi-2.jpg`, dan `isi-3.jpg`, serta (c) animasi garis progres membaca.
- **Motion (`motion/react`):**
  - Gunakan `motion` untuk kemunculan teks bertahap (*staggered reveal*) saat masuk ke layar (`viewport={{ once: true, amount: 0.2 }}`), animasi perpindahan tab filter komentar dan rentang waktu (`layoutId`), serta respons taktil saat tombol diarahkan kursor.
  - Gunakan kurva *easing* yang presisi (`[0.22, 1, 0.36, 1]`) dengan durasi singkat (`0.45s–0.65s`), serta hormati `prefers-reduced-motion`.

## 4. Pengelolaan Aset Gambar & Performa
- Simpan aset lokal di `dashboard/public/images/` (`hero-2.jpg`, `isi-1.jpg`, `isi-2.jpg`, `isi-3.jpg`).
- Tampilkan menggunakan komponen `next/image` dengan atribut `priority` pada `hero-2.jpg` dan ukuran responsif (`sizes`) yang tepat pada seluruh gambar isi.