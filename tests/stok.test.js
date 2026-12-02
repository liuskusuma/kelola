// Jalankan: node --test
const test = require('node:test');
const assert = require('node:assert/strict');
const St = require('../js/stok.js');
const V = require('../js/varian.js');
const H = require('../js/hitung.js');
const P = require('../js/penjualan.js');
const { createStore } = require('../js/store.js');

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

const varian = [
  { id: 'w', nama: 'Warna', banyak: false, pilihan: [{ id: 'nv', nama: 'Navy', harga: 0 }, { id: 'ht', nama: 'Hitam', harga: 0 }] },
  { id: 'u', nama: 'Ukuran', banyak: false, pilihan: [{ id: 'u40', nama: '40', harga: 0 }, { id: 'u41', nama: '41', harga: 0 }] },
  { id: 't', nama: 'Tambahan', banyak: true, pilihan: [{ id: 'kaos', nama: 'Kaos kaki', harga: 10000 }] },
];

test('akun lama tanpa jenis usaha = makanan & minuman', () => {
  assert.equal(St.jenisUsaha({}), 'fnb');
  assert.deepEqual(St.fitur({}), { resep: true, stok: false, kode: false, garansi: false });
  assert.deepEqual(St.fitur({ jenisUsaha: 'toko' }), { resep: false, stok: true, kode: true, garansi: true });
  assert.equal(St.fitur({ jenisUsaha: 'toko', fitur: { garansi: false } }).garansi, false, 'pilihan pemilik menang');
  assert.equal(St.jenisUsaha({ jenisUsaha: 'aneh' }), 'fnb');
});

test('kombinasi stok hanya dari kelompok pilih satu', () => {
  const k = St.kombinasi(varian);
  assert.deepEqual(k.map((c) => c.kunci), ['nv,u40', 'nv,u41', 'ht,u40', 'ht,u41']);
  assert.equal(k[1].label, 'Navy · 41');
  assert.equal(St.kunci(varian, ['u41', 'kaos', 'ht']), 'ht,u41');
  assert.equal(St.kunci(varian, []), 'nv,u40', 'pilihan paling atas');
  assert.deepEqual(St.kombinasi([varian[2]]), []);
  const besar = [{ id: 'a', banyak: false, pilihan: Array.from({ length: 8 }, (_, i) => ({ id: 'a' + i, nama: 'A' + i })) },
    { id: 'b', banyak: false, pilihan: Array.from({ length: 8 }, (_, i) => ({ id: 'b' + i, nama: 'B' + i })) }];
  assert.deepEqual(St.kombinasi(besar), [], 'terlalu banyak kombinasi');
  assert.equal(St.terlaluBanyak(besar), true);
});

test('rapikan stok per varian dan jumlahnya', () => {
  const sv = St.rapikanStokVarian(varian, { 'nv,u40': '4', 'nv,u41': 2, 'ht,u40': '', lama: 9 });
  assert.deepEqual(sv, { 'nv,u40': 4, 'nv,u41': 2 });
  assert.equal(St.jumlah(sv), 6);
});

test('status dan daftar hampir habis', () => {
  assert.equal(St.status({ stok: null }), null);
  assert.equal(St.status({ stok: 0 }), 'habis');
  assert.equal(St.status({ stok: 3 }), 'tipis');
  assert.equal(St.status({ stok: 4 }), 'aman');
  assert.equal(St.status({ stok: 4, stokMin: 5 }), 'tipis');
  const list = St.hampirHabis([
    { id: 'a', data: { nama: 'Raket', stok: 2 } },
    { id: 'b', data: { nama: 'Bola', stok: 14 } },
    { id: 'c', data: { nama: 'Sepatu', stok: 9, varian, stokVarian: { 'nv,u40': 6, 'nv,u41': 2, 'ht,u40': 1, 'ht,u41': 0 } } },
    { id: 'd', data: { nama: 'Jersey', stok: 0 } },
  ]);
  assert.deepEqual(list.map((x) => `${x.nama} ${x.varian}`.trim() + '=' + x.sisa), ['Jersey=0', 'Sepatu Hitam · 41=0', 'Sepatu Hitam · 40=1', 'Raket=2', 'Sepatu Navy · 41=2']);
});

test('stok per varian cukup atau tidak', () => {
  const d = { nama: 'Sepatu', stok: 3, varian, stokVarian: { 'nv,u40': 1, 'nv,u41': 2 } };
  const cari = () => d;
  const k41 = V.kunci('p', ['nv', 'u41']);
  assert.equal(St.cukupVarian({ [k41]: 2 }, cari, V.urai), true);
  assert.equal(St.cukupVarian({ [k41]: 3 }, cari, V.urai), false);
  assert.equal(St.cukupVarian({ [V.kunci('p', ['ht', 'u40'])]: 1 }, cari, V.urai), false, 'kombinasi tanpa stok = 0');
  // Catatan berbeda tetap satu stok.
  assert.equal(St.cukupVarian({ [V.kunci('p', ['nv', 'u40'], 'a')]: 1, [V.kunci('p', ['nv', 'u40'], 'b')]: 1 }, cari, V.urai), false);
});

test('penjualan memotong stok per varian dan pembatalan mengembalikannya', () => {
  const store = createStore(memoryStorage());
  const p = store.put('produk', { nama: 'Sepatu', modal: 300000, harga: 489000, stok: 8, varian, stokVarian: { 'nv,u40': 5, 'nv,u41': 3 } });
  const trx = P.catatPenjualan(store, H, { waktu: '2026-12-02T01:00:00Z', items: [{ produkId: p.id, nama: 'Sepatu', qty: 2, harga: 489000, varian: 'Navy, 41', sv: 'nv,u41' }] });
  assert.equal(trx.data.items[0].sv, 'nv,u41');
  let d = store.get(p.id).data;
  assert.deepEqual(d.stokVarian, { 'nv,u40': 5, 'nv,u41': 1 });
  assert.equal(d.stok, 6);
  P.batalPenjualan(store, trx.id);
  d = store.get(p.id).data;
  assert.deepEqual(d.stokVarian, { 'nv,u40': 5, 'nv,u41': 3 });
  assert.equal(d.stok, 8);
});

test('produk biasa tetap seperti dulu', () => {
  const store = createStore(memoryStorage());
  const p = store.put('produk', { nama: 'Kue', modal: 2000, harga: 5000, stok: 10 });
  const trx = P.catatPenjualan(store, H, { waktu: '2026-12-02T01:00:00Z', items: [{ produkId: p.id, nama: 'Kue', qty: 2, harga: 5000 }] });
  assert.equal(trx.data.potong.varian, undefined);
  assert.equal(store.get(p.id).data.stok, 8);
});

test('cari nama atau kode barang', () => {
  const produk = [{ id: 'a', data: { nama: 'Raket Pro 88', kode: 'RKT-0031' } }, { id: 'b', data: { nama: 'Bola Futsal', kode: '8991234' } }];
  assert.equal(St.cocok(produk[0].data, 'rkt'), true);
  assert.equal(St.cocok(produk[0].data, 'raket 88'), true);
  assert.equal(St.cocok(produk[0].data, 'bola'), false);
  assert.equal(St.cariKode(produk, ' 8991234 ').id, 'b');
  assert.equal(St.cariKode(produk, 'rkt-0031').id, 'a');
  assert.equal(St.cariKode(produk, '899'), null);
});
