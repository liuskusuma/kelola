// Mencatat penjualan ke penyimpanan lokal: hitung modal dan laba, lalu potong stok.
// Dipakai kasir owner dan saat HP owner mengambil penjualan dari akun staff.
(function (root) {
  'use strict';

  const St = typeof module !== 'undefined' && module.exports ? require('./stok.js') : root.KelolaStok;

  // Tambah atau kurangi stok produk dan bahan sesuai `potong` (tanda -1 = kurangi).
  function ubahStok(store, potong, tanda) {
    Object.entries(potong.produk || {}).forEach(([id, n]) => {
      const p = store.get(id);
      if (p && p.data.stok != null) store.put('produk', Object.assign({}, p.data, { stok: p.data.stok + tanda * n }), id);
    });
    Object.entries(potong.bahan || {}).forEach(([id, n]) => {
      const b = store.get(id);
      if (b && b.data.stok != null) store.put('bahan', Object.assign({}, b.data, { stok: b.data.stok + tanda * n }), id);
    });
    // Stok per ukuran/warna (js/stok.js); stok total produk ikut dihitung ulang.
    Object.entries(potong.varian || {}).forEach(([id, isi]) => {
      const p = store.get(id);
      if (p) store.put('produk', St.ubahVarian(p.data, isi, tanda), id);
    });
  }

  // jual = { id?, waktu, items: [{ produkId, nama, qty, harga, varian?, catatan? }], bayar, staff?, metode?, pelanggan?, jatuhTempo? }
  // metode: 'tunai' (bawaan), 'qris', atau 'nanti' (belum dibayar, jadi tagihan).
  // Modal diambil dari data produk saat ini, jadi staff tidak perlu tahu modal.
  function catatPenjualan(store, H, jual) {
    const cari = (id) => { const r = store.get(id); return r ? r.data : null; };
    const cart = {};
    const items = jual.items.map((i) => {
      cart[i.produkId] = (cart[i.produkId] || 0) + i.qty;
      const item = { produkId: i.produkId, nama: i.nama, qty: i.qty, harga: i.harga, modal: H.modalProduk(cari(i.produkId), cari) };
      // Varian dan catatan (lihat js/varian.js) disimpan sebagai teks; `harga` sudah termasuk tambahannya.
      if (i.varian) item.varian = String(i.varian).slice(0, 200);
      if (i.catatan) item.catatan = String(i.catatan).slice(0, 80);
      // Kunci stok per ukuran/warna (lihat js/stok.js).
      if (i.sv) item.sv = String(i.sv).slice(0, 200);
      return item;
    });
    const total = items.reduce((s, i) => s + i.harga * i.qty, 0);
    const laba = items.reduce((s, i) => s + (i.harga - i.modal) * i.qty, 0);
    const potong = H.potonganKeranjang(cart, cari);
    const varian = St.potonganVarian(items, cari);
    if (Object.keys(varian).length) potong.varian = varian;
    const metode = METODE.includes(jual.metode) ? jual.metode : 'tunai';
    const data = { waktu: jual.waktu, items, total, laba, bayar: metode === 'nanti' ? 0 : jual.bayar || total, potong, metode };
    if (jual.staff) data.staff = jual.staff;
    if (jual.midtrans && metode === 'qris') data.midtrans = String(jual.midtrans).slice(0, 50);
    if (metode === 'nanti') {
      const pl = jual.pelanggan || {};
      data.pelanggan = { nama: String(pl.nama || '').trim() || 'Pelanggan', wa: String(pl.wa || '').trim() };
      data.dibayar = [];
      data.lunas = false;
      // Jatuh tempo 'YYYY-MM-DD' (lihat js/tagihan.js); boleh kosong.
      if (/^\d{4}-\d{2}-\d{2}$/.test(jual.jatuhTempo || '')) data.jatuhTempo = jual.jatuhTempo;
    }
    const rec = store.put('transaksi', data, jual.id);
    ubahStok(store, potong, -1);
    return rec;
  }

  const METODE = ['tunai', 'qris', 'nanti'];

  // Sisa tagihan penjualan "bayar nanti"; 0 untuk penjualan yang langsung dibayar.
  function sisaTagihan(d) {
    if (!d || d.metode !== 'nanti') return 0;
    const masuk = (d.dibayar || []).reduce((s, b) => s + (b.jumlah || 0), 0);
    return Math.max(0, d.total - masuk);
  }

  // Catat pembayaran (boleh dicicil) untuk penjualan "bayar nanti".
  function catatBayar(store, id, bayar) {
    const trx = store.get(id);
    if (!trx || trx.data.metode !== 'nanti' || !(bayar.jumlah > 0)) return null;
    const dibayar = (trx.data.dibayar || []).concat([Object.assign({
      waktu: bayar.waktu, jumlah: bayar.jumlah, metode: bayar.metode === 'qris' ? 'qris' : 'tunai',
    }, bayar.midtrans ? { midtrans: String(bayar.midtrans) } : {})]);
    const d = Object.assign({}, trx.data, { dibayar });
    d.lunas = sisaTagihan(d) <= 0;
    return store.put('transaksi', d, id);
  }

  // Pembayaran tagihan lewat link Midtrans (dari Edge Function `midtrans`, aksi 'ambil').
  // Satu pesanan Midtrans hanya dicatat sekali. Mengembalikan transaksi yang berubah.
  function olahBayarMidtrans(store, rows) {
    const hasil = [];
    (rows || []).forEach((b) => {
      const trx = b && store.get(b.ref);
      if (!trx || trx.data.metode !== 'nanti') return;
      if ((trx.data.dibayar || []).some((x) => x.midtrans === b.order_id)) return;
      const rec = catatBayar(store, b.ref, { waktu: b.dibayar || new Date().toISOString(), jumlah: Number(b.jumlah), metode: 'qris', midtrans: b.order_id });
      if (rec) hasil.push(rec);
    });
    return hasil;
  }

  // Nomor WhatsApp untuk tautan wa.me: hanya angka, diawali kode negara 62.
  function nomorWa(nomor) {
    let n = String(nomor || '').replace(/\D/g, '');
    if (n.startsWith('0')) n = '62' + n.slice(1);
    else if (n.startsWith('8')) n = '62' + n;
    return n.length >= 9 ? n : '';
  }

  function batalPenjualan(store, id) {
    const trx = store.get(id);
    if (!trx) return;
    if (trx.data.potong) {
      ubahStok(store, trx.data.potong, 1);
    } else {
      // Penjualan dari versi lama: hanya stok produk yang dipotong.
      trx.data.items.forEach((i) => {
        const p = store.get(i.produkId);
        if (p && p.data.stok != null) store.put('produk', Object.assign({}, p.data, { stok: p.data.stok + i.qty }), p.id);
      });
    }
    store.remove(id);
  }

  // Penjualan dari akun staff yang diambil dari cloud. Yang sudah pernah dicatat
  // (termasuk yang sudah dibatalkan) dilewati, jadi aman kalau terambil dua kali.
  // jatuhTempo(waktu): jatuh tempo bawaan owner untuk tagihan dari staff (boleh tidak diisi).
  function olahPenjualanStaff(store, H, rows, namaStaff, jatuhTempo) {
    let n = 0;
    rows.forEach((row) => {
      if (store.has(row.id)) return;
      const d = row.data || {};
      catatPenjualan(store, H, {
        id: row.id,
        waktu: d.waktu || row.created_at,
        items: (d.items || []).map((i) => ({ produkId: i.produkId, nama: i.nama, qty: Number(i.qty) || 0, harga: Number(i.harga) || 0, varian: i.varian, catatan: i.catatan, sv: i.sv })),
        bayar: d.bayar,
        metode: d.metode,
        pelanggan: d.pelanggan,
        jatuhTempo: d.metode === 'nanti' && jatuhTempo ? jatuhTempo(d.waktu || row.created_at) : null,
        staff: namaStaff(row.staff_id) || 'Staff',
      });
      n += 1;
    });
    return n;
  }

  const api = { ubahStok, catatPenjualan, batalPenjualan, olahPenjualanStaff, sisaTagihan, catatBayar, olahBayarMidtrans, nomorWa };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.KelolaPenjualan = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
