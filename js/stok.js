// Jenis usaha, fitur, dan stok barang (toko): stok per ukuran/warna, hampir habis, kode barang.
// Tanpa DOM, jadi bisa diuji dengan `node --test`.
//
// profil.data.jenisUsaha = 'fnb' | 'toko' | 'umum' (kosong = 'fnb', untuk akun lama).
// profil.data.fitur = { resep, stok, kode, garansi } (kosong = ikut jenis usaha).
// produk.data:
// - kode:       kode barang / barcode (boleh kosong)
// - garansi:    teks garansi di struk, mis. "Garansi 30 hari" (boleh kosong)
// - stokMin:    batas "hampir habis" (kosong = BATAS_BAWAAN)
// - stokVarian: { kunci: jumlah } stok per kombinasi pilihan "pilih satu" (mis. Navy + 41).
//               Kunci = id pilihan, urut sesuai kelompok, dipisah koma. Kalau ada,
//               `stok` produk = jumlah semua stokVarian.
// Penjualan menyimpan kunci itu di `items[].sv`, dan potongannya di `potong.varian`.
(function (root) {
  'use strict';

  const BATAS_BAWAAN = 3;
  const MAKS_KOMBINASI = 60;
  const MAKS_KODE = 40;
  const MAKS_GARANSI = 40;

  // Fitur yang menyala untuk setiap jenis usaha. Semua bisa diubah sendiri di Akun.
  const JENIS = {
    fnb: { resep: true, stok: false, kode: false, garansi: false },
    toko: { resep: false, stok: true, kode: true, garansi: true },
    umum: { resep: false, stok: false, kode: false, garansi: false },
  };
  const FITUR = ['resep', 'stok', 'kode', 'garansi'];

  const jenisUsaha = (p) => (p && JENIS[p.jenisUsaha] ? p.jenisUsaha : 'fnb');

  // Fitur yang berlaku: bawaan jenis usaha, ditimpa pilihan pemilik.
  function fitur(p) {
    const hasil = Object.assign({}, JENIS[jenisUsaha(p)]);
    const f = (p && p.fitur) || {};
    FITUR.forEach((k) => { if (typeof f[k] === 'boolean') hasil[k] = f[k]; });
    return hasil;
  }

  // Kelompok yang stoknya dihitung per pilihan: semua kelompok "pilih satu".
  const kelompokStok = (varian) => (varian || []).filter((g) => !g.banyak && g.pilihan && g.pilihan.length);

  // Semua kombinasi pilihan, mis. [{ kunci: 'a,x', label: 'Navy · 41' }, ...].
  // Kosong kalau tidak ada kelompok "pilih satu" atau kombinasinya terlalu banyak.
  function kombinasi(varian) {
    const grup = kelompokStok(varian);
    if (!grup.length) return [];
    const n = grup.reduce((s, g) => s * g.pilihan.length, 1);
    if (n > MAKS_KOMBINASI) return [];
    let hasil = [{ ids: [], nama: [] }];
    grup.forEach((g) => {
      const baru = [];
      hasil.forEach((h) => g.pilihan.forEach((o) => baru.push({ ids: h.ids.concat(o.id), nama: h.nama.concat(o.nama) })));
      hasil = baru;
    });
    return hasil.map((h) => ({ kunci: h.ids.join(','), label: h.nama.join(' · ') }));
  }

  const terlaluBanyak = (varian) => kelompokStok(varian).reduce((s, g) => s * g.pilihan.length, 1) > MAKS_KOMBINASI;

  // Kunci stok dari pilihan pembeli (id pilihan apa saja, urutan bebas).
  function kunci(varian, ids) {
    const mau = new Set(ids || []);
    const grup = kelompokStok(varian);
    if (!grup.length) return '';
    return grup.map((g) => (g.pilihan.find((o) => mau.has(o.id)) || g.pilihan[0]).id).join(',');
  }

  const pakaiStokVarian = (d) => !!(d && d.stokVarian && typeof d.stokVarian === 'object' && kelompokStok(d.varian).length);

  // Sisa stok satu kombinasi (kombinasi yang tidak dicatat = 0).
  const sisaVarian = (d, k) => (pakaiStokVarian(d) ? Number(d.stokVarian[k]) || 0 : null);

  // Rapikan stok per kombinasi: hanya kombinasi yang masih ada, angka saja.
  function rapikanStokVarian(varian, isi) {
    const out = {};
    kombinasi(varian).forEach((c) => {
      const v = isi && isi[c.kunci];
      if (v !== '' && v != null && Number.isFinite(Number(v))) out[c.kunci] = Number(v);
    });
    return out;
  }

  const jumlah = (sv) => Object.values(sv || {}).reduce((s, n) => s + (Number(n) || 0), 0);

  const batas = (d) => (d && Number.isFinite(Number(d.stokMin)) && d.stokMin !== '' && d.stokMin != null ? Number(d.stokMin) : BATAS_BAWAAN);

  // Status stok untuk tanda di kasir dan daftar produk: null (tidak dihitung), 'habis', 'tipis', 'aman'.
  function status(d) {
    if (!d || d.stok == null || d.mode === 'paket') return null;
    if (d.stok <= 0) return 'habis';
    return d.stok <= batas(d) ? 'tipis' : 'aman';
  }

  // Barang yang hampir habis atau habis, per produk dan per kombinasi varian.
  // produk = [{ id, data }]. Hasil: [{ id, nama, varian, sisa, habis }]
  function hampirHabis(produk) {
    const out = [];
    (produk || []).forEach((p) => {
      const d = p.data;
      if (!d || d.stok == null || d.mode === 'paket') return;
      const b = batas(d);
      if (pakaiStokVarian(d)) {
        kombinasi(d.varian).forEach((c) => {
          const sisa = Number(d.stokVarian[c.kunci]) || 0;
          if (c.kunci in d.stokVarian && sisa <= b) out.push({ id: p.id, nama: d.nama, varian: c.label, sisa, habis: sisa <= 0 });
        });
      } else if (d.stok <= b) {
        out.push({ id: p.id, nama: d.nama, varian: '', sisa: d.stok, habis: d.stok <= 0 });
      }
    });
    return out.sort((a, b) => a.sisa - b.sisa || a.nama.localeCompare(b.nama, 'id'));
  }

  // Keranjang { kunciKeranjang: qty } -> { produkId: { kunciStok: qty } } untuk produk yang stoknya per varian.
  // urai: KelolaVarian.urai.
  function perVarian(cart, cari, urai) {
    const out = {};
    Object.entries(cart || {}).forEach(([k, qty]) => {
      const u = urai(k);
      const d = cari(u.produkId);
      if (!pakaiStokVarian(d)) return;
      const sv = kunci(d.varian, u.ids);
      out[u.produkId] = out[u.produkId] || {};
      out[u.produkId][sv] = (out[u.produkId][sv] || 0) + qty;
    });
    return out;
  }

  // Apakah stok per varian cukup untuk keranjang ini.
  function cukupVarian(cart, cari, urai) {
    return Object.entries(perVarian(cart, cari, urai)).every(([id, isi]) => {
      const d = cari(id);
      return Object.entries(isi).every(([k, n]) => (Number(d.stokVarian[k]) || 0) >= n - 1e-9);
    });
  }

  // Potongan stok per varian dari item penjualan [{ produkId, qty, sv }].
  function potonganVarian(items, cari) {
    const out = {};
    (items || []).forEach((i) => {
      if (!i.sv || !pakaiStokVarian(cari(i.produkId))) return;
      out[i.produkId] = out[i.produkId] || {};
      out[i.produkId][i.sv] = (out[i.produkId][i.sv] || 0) + (i.qty || 0);
    });
    return out;
  }

  // Data produk setelah stok per varian ditambah/dikurangi (tanda -1 = kurangi). Stok total ikut dihitung ulang.
  function ubahVarian(d, isi, tanda) {
    if (!pakaiStokVarian(d)) return d;
    const sv = Object.assign({}, d.stokVarian);
    Object.entries(isi || {}).forEach(([k, n]) => { sv[k] = (Number(sv[k]) || 0) + tanda * n; });
    return Object.assign({}, d, { stokVarian: sv, stok: jumlah(sv) });
  }

  const rapikanKode = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, MAKS_KODE);
  const rapikanGaransi = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim().slice(0, MAKS_GARANSI);

  // Cocok dengan kata pencarian (nama atau kode barang, huruf besar/kecil sama saja).
  function cocok(d, q) {
    const kata = String(q || '').toLowerCase().trim();
    if (!kata) return true;
    const isi = `${d.nama || ''} ${d.kode || ''}`.toLowerCase();
    return kata.split(/\s+/).every((k) => isi.includes(k));
  }

  // Produk dengan kode yang persis sama (hasil scan barcode).
  function cariKode(produk, kode) {
    const k = rapikanKode(kode).toLowerCase();
    if (!k) return null;
    return (produk || []).find((p) => p.data.kode && p.data.kode.toLowerCase() === k) || null;
  }

  const api = {
    BATAS_BAWAAN, MAKS_KOMBINASI, MAKS_KODE, MAKS_GARANSI, JENIS, FITUR,
    jenisUsaha, fitur, kelompokStok, kombinasi, terlaluBanyak, kunci, pakaiStokVarian, sisaVarian, rapikanStokVarian, jumlah,
    batas, status, hampirHabis, perVarian, cukupVarian, potonganVarian, ubahVarian, rapikanKode, rapikanGaransi, cocok, cariKode,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KelolaStok = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
