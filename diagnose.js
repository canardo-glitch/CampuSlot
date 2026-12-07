require('dotenv').config();
const mysql = require('mysql2/promise');
const ejs   = require('ejs');
const path  = require('path');
const fs    = require('fs');

const money = v => Number(v||0).toLocaleString('en-PH',{minimumFractionDigits:2});
const esc   = v => v == null ? '' : String(v);

async function run(){
  const pool = mysql.createPool({
    host: process.env.DB_HOST||'127.0.0.1',
    user: process.env.DB_USER||'root',
    password: process.env.DB_PASS||'',
    database: process.env.DB_NAME||'room_lab_reservation'
  });

  const [buildings] = await pool.query('SELECT * FROM buildings ORDER BY name');
  const [rows]      = await pool.query('SELECT r.*,b.name building_name FROM rooms r JOIN buildings b ON b.id=r.building_id ORDER BY b.id,r.room_number,r.id');

  console.log('buildings:', buildings.length);
  console.log('rooms:', rows.length);

  // Check operating_start type
  if(rows[0]) {
    console.log('operating_start type:', typeof rows[0].operating_start, '| value:', rows[0].operating_start);
    console.log('operating_end   type:', typeof rows[0].operating_end,   '| value:', rows[0].operating_end);
  }

  const tpl = fs.readFileSync(path.join('views','admin','rooms.ejs'), 'utf8');

  try {
    const html = ejs.render(tpl, {
      page_title: 'Manage Rooms',
      user: { name: 'Admin', role: 'admin' },
      flash: { success: null, error: null },
      csrf: 'test',
      money, esc,
      buildings,
      rows,
      edit: null,
      fromBuilding: null
    }, { filename: path.join(process.cwd(),'views','admin','rooms.ejs') });

    console.log('\n✓ rooms.ejs rendered OK, length:', html.length);
  } catch(e) {
    console.error('\n✗ RENDER FAILED:', e.message);
    console.error(e.stack);
  }

  // Also test admin-header partial directly
  const headerTpl = fs.readFileSync(path.join('views','partials','admin-header.ejs'), 'utf8');
  try {
    ejs.render(headerTpl, {
      page_title: 'test', user: {name:'Admin',role:'admin'},
      flash:{success:null,error:null}, csrf:'test', money, esc
    }, { filename: path.join(process.cwd(),'views','partials','admin-header.ejs') });
    console.log('✓ admin-header.ejs OK');
  } catch(e) {
    console.error('✗ admin-header FAILED:', e.message);
  }

  await pool.end();
}

run().catch(e => { console.error('TOP LEVEL ERROR:', e.message, '\n', e.stack); process.exit(1); });
