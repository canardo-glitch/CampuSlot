require('dotenv').config();
const express=require('express'); const session=require('express-session'); const mysql=require('mysql2/promise'); const bcrypt=require('bcryptjs'); const path=require('path'); const fs=require('fs'); const multer=require('multer');const {csrfProtection}=require('./csrf');const {verifyImageUpload}=require('./image-upload');const {activeSessionUser}=require('./session-auth');const {buildFloorSections,filterRoomsByMaxFloor}=require('./facility-floors');const {maintenanceTimingLabel}=require('./maintenance-notice');const {nextIsoDate}=require('./reservation-notice');const {createGoogleAuthorizationUrl,fetchGoogleProfile}=require('./google-oauth');const app=express(); const PORT=Number(process.env.PORT||10000);
if(!Number.isInteger(PORT)||PORT<1||PORT>65535)throw new Error('PORT must be an integer between 1 and 65535.');
const {MysqlSessionStore}=require('./mysql-session-store');
const {availabilityReservationPrefill,isValidAvailabilityTime,isValidIsoDate}=require('./reservation-prefill');
const {addDays: addScheduleDays,buildRoomWeekSchedule,weekStartFor}=require('./room-week-schedule');
const {createVerificationChallenge,checkVerificationCode}=require('./registration-verification');
const {createRegistrationEmailSender}=require('./registration-email');
const {createDatabaseConfig}=require('./database-config');
const {ensureBaseSchema}=require('./database-schema');
const connectionConfig=createDatabaseConfig(process.env);
const crypto=require('crypto');
if(process.env.NODE_ENV==='production'&&!process.env.SESSION_SECRET) throw new Error('SESSION_SECRET must be configured in production.');
const sessionSecret=process.env.SESSION_SECRET||crypto.randomBytes(32).toString('hex');
const sendRegistrationVerificationEmail=createRegistrationEmailSender(process.env);
if(process.env.TRUST_PROXY){
  const trustProxy=process.env.TRUST_PROXY.trim();
  app.set('trust proxy',/^\d+$/.test(trustProxy)?Number(trustProxy):trustProxy);
}

async function ensureSessionStoreSchema(dbPool) {
  await dbPool.query(
    `CREATE TABLE IF NOT EXISTS sessions (
      session_id VARCHAR(128) NOT NULL,
      expires BIGINT UNSIGNED NULL,
      data MEDIUMTEXT NOT NULL,
      PRIMARY KEY (session_id),
      KEY sessions_expires_idx (expires)
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_bin`
  );
  await dbPool.query('DELETE FROM sessions WHERE expires IS NOT NULL AND expires <= UNIX_TIMESTAMP()');
  await dbPool.query(
    `CREATE TABLE IF NOT EXISTS reservation_waitlist (
      id INT AUTO_INCREMENT PRIMARY KEY,
      user_id INT NOT NULL,
      room_id INT NOT NULL,
      reservation_date DATE NOT NULL,
      start_time TIME NOT NULL,
      end_time TIME NOT NULL,
      status ENUM('waiting','notified','fulfilled','cancelled') NOT NULL DEFAULT 'waiting',
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      notified_at TIMESTAMP NULL,
      UNIQUE KEY uq_waitlist_user_slot (user_id, room_id, reservation_date, start_time, end_time),
      KEY idx_waitlist_slot_status (room_id, reservation_date, status),
      CONSTRAINT fk_waitlist_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      CONSTRAINT fk_waitlist_room FOREIGN KEY (room_id) REFERENCES rooms(id) ON DELETE CASCADE
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
}

async function initializeDatabase() {
  const candidatePool=mysql.createPool(connectionConfig);
  try {
    await candidatePool.query('SELECT 1');
    await ensureBaseSchema({dbPool:candidatePool,mysql,connectionConfig});
    return candidatePool;
  } catch (error) {
    await candidatePool.end();
    if (error.code !== 'ER_BAD_DB_ERROR') {
      throw error;
    }

    const bootstrapConnection = await mysql.createConnection({
      host: connectionConfig.host,
      port: connectionConfig.port,
      user: connectionConfig.user,
      password: connectionConfig.password,
      ssl: connectionConfig.ssl,
      multipleStatements: true
    });

    try {
      await bootstrapConnection.query(`CREATE DATABASE IF NOT EXISTS \`${connectionConfig.database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
      await bootstrapConnection.query(`USE \`${connectionConfig.database}\``);
      const schemaSql = fs.readFileSync(path.join(__dirname, 'database', 'schema.sql'), 'utf8');
      await bootstrapConnection.query(schemaSql);
    } finally {
      await bootstrapConnection.end();
    }

    const readyPool = mysql.createPool(connectionConfig);
    await readyPool.query('SELECT 1');
    await ensureBaseSchema({dbPool:readyPool,mysql,connectionConfig});
    return readyPool;
  }
}

let pool;

async function completeElapsedReservations(){
  const [result]=await pool.execute("UPDATE reservations SET status='completed' WHERE status='approved' AND TIMESTAMP(reservation_date,end_time)<=NOW()");
  return Number(result.affectedRows)||0;
}

async function updateMaintenanceStatuses(){
  const localNow="CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00')";
  const [result]=await pool.execute(
    `UPDATE maintenance
     SET status=CASE WHEN end_datetime<=${localNow} THEN 'completed' ELSE 'ongoing' END
     WHERE status IN ('scheduled','ongoing')
       AND (end_datetime<=${localNow} OR (status='scheduled' AND start_datetime<=${localNow}))`
  );
  return Number(result.affectedRows)||0;
}

// Multer setup for image uploads
const uploadDirectory=path.join(__dirname,'public/assets/uploads');
fs.mkdirSync(uploadDirectory,{recursive:true});
const imageExtensions={'image/jpeg':'.jpg','image/png':'.png','image/gif':'.gif','image/webp':'.webp'};
const upload=multer({
  storage:multer.memoryStorage(),
  fileFilter:(req,file,cb)=>{if(Object.hasOwn(imageExtensions,file.mimetype))return cb(null,true);cb(new Error('Unsupported image format'),false);},
  limits:{fileSize:10*1024*1024}
});
function receiveFacilityImage(req,res,next){
  upload.single('image')(req,res,error=>{
    if(error)return next(error);
    if(!req.file)return next();
    const verifiedMime=verifyImageUpload(req.file.buffer,req.file.mimetype);
    if(!verifiedMime)return next(new Error('Unsupported image format'));
    req.file.filename=crypto.randomBytes(16).toString('hex')+imageExtensions[verifiedMime];
    req.file.destination=uploadDirectory;
    req.file.path=path.join(uploadDirectory,req.file.filename);
    fs.promises.writeFile(req.file.path,req.file.buffer,{flag:'wx'}).then(
      ()=>next(),
      error=>fs.promises.unlink(req.file.path).catch(cleanupError=>console.error('Could not remove incomplete image upload:',cleanupError.message)).then(()=>next(error))
    );
  });
}
app.use(express.urlencoded({extended:true})); app.use(express.json()); app.use(session({secret:sessionSecret,store:new MysqlSessionStore(()=>pool),resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:8*60*60*1000}})); app.use(csrfProtection(process.env.APP_ORIGIN||'')); app.use((req,res,next)=>{res.setHeader('X-Content-Type-Options','nosniff');next();}); app.use(express.static(path.join(__dirname,'public'))); app.use((req,res,next)=>{if(!req.session.user_id)return next();currentUser(req).then(()=>next()).catch(next)}); app.set('view engine','ejs'); app.set('views',path.join(__dirname,'views'));
const esc=v=>v==null?'':String(v);
function manilaDateToday(){
  const parts=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  const values=Object.fromEntries(parts.map(part=>[part.type,part.value]));
  return `${values.year}-${values.month}-${values.day}`;
}
function csrf(req){if(!req.session.csrf) req.session.csrf=require('crypto').randomBytes(32).toString('hex'); return req.session.csrf;}
function flash(req,key,msg){if(msg){req.session.flash={...(req.session.flash||{}),[key]:msg};return;} const v=req.session.flash?.[key]; if(req.session.flash) delete req.session.flash[key]; return v;}
async function currentUser(req){if(!req.session?.user_id)return null; const [r]=await pool.execute('SELECT * FROM users WHERE id=?',[req.session.user_id]); return activeSessionUser(req,r[0]);}
function googleOAuthConfig(){
  const clientId=(process.env.GOOGLE_CLIENT_ID||'').trim();
  const clientSecret=(process.env.GOOGLE_CLIENT_SECRET||'').trim();
  const redirectUri=(process.env.GOOGLE_REDIRECT_URI||'').trim();
  if(!clientId||!clientSecret||!redirectUri)return null;
  try{
    const redirect=new URL(redirectUri);
    const localHttp=redirect.protocol==='http:'&&['localhost','127.0.0.1','[::1]'].includes(redirect.hostname);
    if((redirect.protocol!=='https:'&&!localHttp)||redirect.username||redirect.password||redirect.search||redirect.hash||redirect.pathname!=='/auth/google/callback')return null;
  }catch{return null}
  return {clientId,clientSecret,redirectUri};
}
async function adminNavBadges(userId){
  // small live counters for the admin sidebar; never allowed to break a page
  const out={reservations:0,feedback:0,notifications:0};
  try{const [[a]]=await pool.query("SELECT COUNT(*) n FROM reservations WHERE status='pending'");out.reservations=a.n;}catch(e){}
  try{const [[b]]=await pool.query("SELECT COUNT(*) n FROM issue_reports WHERE status IN ('open','in_progress')");out.feedback=b.n;}catch(e){}
  try{const [[c]]=await pool.execute('SELECT COUNT(*) n FROM notifications WHERE user_id=? AND is_read=0',[userId||0]);out.notifications=c.n;}catch(e){}
  return out;
}
async function render(req,res,view,title,data={}){try{const _u=await currentUser(req);const isAdminView=String(view).startsWith('admin/');const navBadges=isAdminView?await adminNavBadges(_u&&_u.id):undefined;let userNavBadges={notifications:0};if(_u&&!isAdminView){const [[unread]]=await pool.execute('SELECT COUNT(*) total FROM notifications WHERE user_id=? AND is_read=0',[_u.id]);userNavBadges.notifications=Number(unread.total)||0;}res.render(view,{page_title:title,user:_u,navBadges,userNavBadges,flash:{success:flash(req,'success'),error:flash(req,'error')},csrf:csrf(req),esc,maintenanceTimingLabel,...data});}catch(e){console.error('Render error in',view,e.message);res.status(500).send('Server error. Check your Node.js/MySQL configuration.');}}
function login(req,res){if(!req.session?.user_id){res.redirect('/login.php'); return false;} return true;}
function role(roles){return async(req,res,next)=>{try{const u=await currentUser(req);if(!u)return res.redirect('/admin/login.php');if(!roles.includes(u.role))return res.status(403).type('text').send(`Access denied. Your account role is ${u.role}; this page requires ${roles.join(' or ')}. Sign in with an authorized account at /admin/login.php.`);next();}catch(e){next(e);}}}
async function audit(req,action,details=''){await pool.execute('INSERT INTO activity_logs(user_id,action,details) VALUES(?,?,?)',[req.session.user_id||null,action,details]);}
async function notifyUser(userId,title,message,type='System'){if(!userId)return;await pool.execute('INSERT INTO notifications(user_id,title,message,notification_type) VALUES(?,?,?,?)',[userId,title,message,type]);}
async function notifyAvailableWaitlistSlots(roomId,reservationDate){
  const connection=await pool.getConnection();
  try{
    await connection.beginTransaction();
    const [rooms]=await connection.execute('SELECT id,name,room_number FROM rooms WHERE id=? FOR UPDATE',[roomId]);
    if(!rooms[0]){
      await connection.commit();
      return;
    }
    const [waitlist]=await connection.execute(`SELECT w.id,w.user_id,w.start_time,w.end_time
      FROM reservation_waitlist w
      WHERE w.room_id=? AND w.reservation_date=? AND w.status='waiting'
        AND (w.reservation_date>DATE(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00'))
          OR (w.reservation_date=DATE(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00'))
            AND w.start_time>TIME(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00'))))
        AND NOT EXISTS (
          SELECT 1 FROM reservations r
          WHERE r.room_id=w.room_id AND r.reservation_date=w.reservation_date
            AND r.status IN ('pending','approved')
            AND r.start_time<w.end_time AND r.end_time>w.start_time
        )
        AND NOT EXISTS (
          SELECT 1 FROM maintenance m
          WHERE m.room_id=w.room_id AND m.status IN ('scheduled','ongoing')
            AND m.start_datetime<CONCAT(w.reservation_date,' ',w.end_time)
            AND m.end_datetime>CONCAT(w.reservation_date,' ',w.start_time)
        )
      FOR UPDATE`,[roomId,reservationDate]);
    for(const entry of waitlist){
      const [updated]=await connection.execute(
        "UPDATE reservation_waitlist SET status='notified',notified_at=NOW() WHERE id=? AND status='waiting'",
        [entry.id]
      );
      if(updated.affectedRows){
        const start=String(entry.start_time).slice(0,5);
        const end=String(entry.end_time).slice(0,5);
        await connection.execute(
          'INSERT INTO notifications(user_id,title,message,notification_type) VALUES(?,?,?,?)',
          [entry.user_id,'Waitlisted slot available',`A slot is now available in ${rooms[0].name} (${rooms[0].room_number}) on ${reservationDate} from ${start} to ${end}. Reserve it before someone else does.`, 'Reservation']
        );
      }
    }
    await connection.commit();
  }catch(error){
    await connection.rollback();
    throw error;
  }finally{
    connection.release();
  }
}
async function ensureBootstrapAdmin(){
  const email=(process.env.ADMIN_EMAIL||'').trim().toLowerCase();
  const password=process.env.ADMIN_PASSWORD||'';
  if(!email&&!password){
    const [[admin]]=await pool.execute("SELECT COUNT(*) total FROM users WHERE role='admin' AND status='active'");
    if(!Number(admin.total)) console.warn('No active administrator exists. Set ADMIN_EMAIL and ADMIN_PASSWORD to provision one.');
    return;
  }
  if(!email||!password) throw new Error('Set both ADMIN_EMAIL and ADMIN_PASSWORD to provision an administrator.');
  if(!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.length>150) throw new Error('ADMIN_EMAIL must be a valid email address of 150 characters or fewer.');
  if(Buffer.byteLength(password,'utf8')<12||Buffer.byteLength(password,'utf8')>72) throw new Error('ADMIN_PASSWORD must be 12 to 72 bytes long.');
  const [existing]=await pool.execute('SELECT id,role FROM users WHERE email=? LIMIT 1',[email]);
  if(existing[0]){
    if(existing[0].role!=='admin') throw new Error('ADMIN_EMAIL is already assigned to a non-administrator account.');
    return;
  }
  await pool.execute(
    'INSERT INTO users(name,user_code,email,password_hash,role,department,year_section,contact_number,status) VALUES(?,?,?,?,?,?,?,?,?)',
    ['System Administrator','ADMIN-BOOTSTRAP',email,await bcrypt.hash(password,10),'admin','Administration','','','active']
  );
}
async function ensureSystemSettingsSchema(){
  await pool.query(
    `CREATE TABLE IF NOT EXISTS system_settings (
      setting_key VARCHAR(64) NOT NULL PRIMARY KEY,
      setting_value VARCHAR(255) NOT NULL,
      updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci`
  );
  await pool.execute(
    `INSERT IGNORE INTO system_settings (setting_key,setting_value) VALUES
      ('system_name','CampuSlot'),
      ('contact_info','admin@campuslot.com'),
      ('operating_hours','07:00 - 21:00'),
      ('reservation_rules','One booking per time slot')`
  );
}
function normalizeRoomFloor(value){
  const normalized=String(value||'').trim().toLowerCase();
  if(!normalized) return null;
  if(normalized.includes('ground')) return '1st Floor';
  const wordMatch=normalized.match(/\b(first|second|third|fourth)\b/);
  const numberMatch=normalized.match(/\b([1-4])(?:st|nd|rd|th)?\b/);
  const floorNumber=numberMatch ? Number(numberMatch[1]) : ({first:1,second:2,third:3,fourth:4}[wordMatch?.[1]]||0);
  return ({1:'1st Floor',2:'2nd Floor',3:'3rd Floor',4:'4th Floor'})[floorNumber]||null;
}
function maxFloorForBuilding(code){
  return code==='CTHBM'?2:Infinity;
}
async function ensureBuildingFloorLayout(){
  const floorLabels={1:'1st Floor',2:'2nd Floor',3:'3rd Floor',4:'4th Floor'};
  const curatedBuildingCodes=new Set(['CEA-II','CAS','CITD','CTHBM']);
  const defaultBuildingCodes=new Set(['MAB','ITB','ENG','SCI','BAB','IRB','CCS']);
  const floorNumber=value=>{
    const normalized=String(value||'').trim().toLowerCase();
    if(normalized.includes('ground')) return 1;
    const numeric=normalized.match(/\d+/);
    if(numeric) return Number(numeric[0]);
    return ({first:1,second:2,third:3,fourth:4}[normalized.split(/\s+/)[0]]||0);
  };
  const roomNumberFor=async(buildingId,base)=>{
    let candidate=base;
    let suffix=1;
    while(true){
      const [existing]=await pool.execute('SELECT id FROM rooms WHERE building_id=? AND room_number=? LIMIT 1',[buildingId,candidate]);
      if(!existing.length) return candidate;
      suffix++;
      candidate=`${base}-${suffix}`;
    }
  };
  const [buildings]=await pool.query('SELECT id,code,name FROM buildings ORDER BY id');
  for(const building of buildings){
    if(building.code==='CTHBM'){
      await pool.execute(
        `DELETE r FROM rooms r
         JOIN buildings b ON b.id=r.building_id
         WHERE b.code='CTHBM'
           AND r.floor IN ('3rd Floor','4th Floor')
           AND r.room_number REGEXP '^SYS-2-L[34](-[2-4])?$'
           AND r.name LIKE CONCAT(b.name,' Laboratory % - % Floor')
           AND r.description='Available laboratory space'
           AND r.capacity=30 AND r.status='available'
           AND NOT EXISTS (SELECT 1 FROM equipment e WHERE e.room_id=r.id)
           AND NOT EXISTS (SELECT 1 FROM reservations x WHERE x.room_id=r.id)
           AND NOT EXISTS (SELECT 1 FROM maintenance m WHERE m.room_id=r.id)
           AND NOT EXISTS (SELECT 1 FROM issue_reports i WHERE i.room_id=r.id)`
      );
    }
    // Keep curated and admin-created buildings out of generic seeding.
    if(curatedBuildingCodes.has(building.code)||/college of arts\s*(?:&|and)\s*sciences?/i.test(building.name||'')) continue;
    if(!defaultBuildingCodes.has(building.code)) continue;
    const [existingRooms]=await pool.execute('SELECT id,floor,room_type FROM rooms WHERE building_id=? ORDER BY id',[building.id]);
    if(building.code!=='CCS'){
      let nextLabFloor=2;
      for(const room of existingRooms){
        if(floorNumber(room.floor)<=4) continue;
        const isLab=/lab(?:oratory)?/i.test(room.room_type||'');
        const targetFloor=isLab ? nextLabFloor++ : 1;
        await pool.execute('UPDATE rooms SET floor=? WHERE id=?',[floorLabels[targetFloor]||'4th Floor',room.id]);
        if(isLab && nextLabFloor>4) nextLabFloor=2;
      }

      await pool.execute("UPDATE rooms SET room_type='Classroom' WHERE building_id=? AND LOWER(TRIM(floor)) IN ('1st floor','ground floor','ground') AND LOWER(COALESCE(room_type,'')) LIKE '%laboratory%'",[building.id]);
      for(const floor of [2,3,4]){
        await pool.execute("UPDATE rooms SET room_type='Laboratory' WHERE building_id=? AND LOWER(TRIM(floor))=? AND LOWER(COALESCE(room_type,'')) NOT LIKE '%laboratory%'",[building.id,floorLabels[floor].toLowerCase()]);
      }
    }

    const [firstFloorRooms]=await pool.execute("SELECT id,room_number,capacity FROM rooms WHERE building_id=? AND LOWER(TRIM(floor)) IN ('1st floor','ground floor','ground') ORDER BY room_number,id",[building.id]);
    const [allBuildingRooms]=await pool.execute('SELECT room_number FROM rooms WHERE building_id=?',[building.id]);
    const usedRoomNumbers=new Set(allBuildingRooms.map(room=>String(room.room_number)));
    const numericFirstFloorNumbers=firstFloorRooms.map(room=>Number(room.room_number)).filter(number=>Number.isSafeInteger(number)&&number>=100);
    const roomNumberPrefix=numericFirstFloorNumbers.length
      ?Math.floor(Math.max(...numericFirstFloorNumbers)/100)*100
      :100;
    while(firstFloorRooms.length<5){
      const nextNumber=numericFirstFloorNumbers.length
        ?Math.max(...numericFirstFloorNumbers)+1
        :roomNumberPrefix+1;
      let roomNumber=nextNumber;
      while(usedRoomNumbers.has(String(roomNumber))) roomNumber++;
      const capacity=Number(firstFloorRooms[0]?.capacity)||40;
      const [result]=await pool.execute("INSERT INTO rooms(building_id,name,room_number,floor,room_type,capacity,description,status) VALUES(?,?,?,'1st Floor','Classroom',?,'General-purpose room on the first floor','available')",[building.id,`General Room ${roomNumber}`,String(roomNumber),capacity]);
      usedRoomNumbers.add(String(roomNumber));
      numericFirstFloorNumbers.push(roomNumber);
      firstFloorRooms.push({id:result.insertId,room_number:String(roomNumber),capacity});
    }

    if(building.code!=='CCS'){
      for(const floor of [2,3,4]){
        const [labCounts]=await pool.execute("SELECT COUNT(*) total,COALESCE(SUM(status='available'),0) available FROM rooms WHERE building_id=? AND LOWER(TRIM(floor))=? AND LOWER(COALESCE(room_type,'')) LIKE '%laboratory%'",[building.id,floorLabels[floor].toLowerCase()]);
        let total=Number(labCounts[0].total||0);
        let available=Number(labCounts[0].available||0);
        while(total<4 || available<1){
          const roomNumber=await roomNumberFor(building.id,`SYS-${building.id}-L${floor}`);
          const sequence=total+1;
          await pool.execute("INSERT INTO rooms(building_id,name,room_number,floor,room_type,capacity,description,status) VALUES(?,?,?,?,'Laboratory',30,?,'available')",[building.id,`${building.name||building.code||'Building'} Laboratory ${sequence} - ${floorLabels[floor]}`,roomNumber,floorLabels[floor],'Available laboratory space']);
          total++;
          available++;
        }
      }
    }
  }
}
async function ensureIssueReportSchema(){
  try{await pool.query("ALTER TABLE issue_reports ADD COLUMN reservation_id INT NULL")}catch(e){}
  try{await pool.query("ALTER TABLE issue_reports ADD COLUMN priority ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal'")}catch(e){}
}
async function ensureMaintenanceSchema(){
  try{await pool.query("ALTER TABLE maintenance ADD COLUMN assigned_to VARCHAR(100) NULL")}catch(e){}
  try{await pool.query("ALTER TABLE maintenance ADD COLUMN priority ENUM('low','normal','high','urgent') NOT NULL DEFAULT 'normal'")}catch(e){}
}
async function removeLegacyRoomRateColumn(){
  const [columns]=await pool.execute(
    "SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='rooms' AND column_name='hourly_rate' LIMIT 1"
  );
  if(columns.length) await pool.query('ALTER TABLE rooms DROP COLUMN hourly_rate');
}
async function ensureReservationPeopleCountNullable(){
  const [columns]=await pool.execute(
    "SELECT IS_NULLABLE FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='reservations' AND column_name='people_count' LIMIT 1"
  );
  if(columns.length&&!['YES',true,1].includes(columns[0].IS_NULLABLE)){
    await pool.query('ALTER TABLE reservations MODIFY COLUMN people_count INT NULL DEFAULT NULL');
  }
}
async function ensureCommunicationsSchema(){
  try{await pool.query("ALTER TABLE announcements ADD COLUMN audience VARCHAR(50) NOT NULL DEFAULT 'all_users'")}catch(e){}
  try{await pool.query("ALTER TABLE announcements ADD COLUMN priority ENUM('low','normal','high') NOT NULL DEFAULT 'normal'")}catch(e){}
  try{await pool.query("ALTER TABLE announcements ADD COLUMN publish_date DATE NULL")}catch(e){}
  try{await pool.query("ALTER TABLE announcements ADD COLUMN expiration_date DATE NULL")}catch(e){}
  const [notificationTypeColumn]=await pool.execute(
    "SELECT COLUMN_TYPE FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='notifications' AND column_name='notification_type' LIMIT 1"
  );
  if(notificationTypeColumn[0]&&(
    notificationTypeColumn[0].COLUMN_TYPE.includes("'Report Issue'")||
    notificationTypeColumn[0].COLUMN_TYPE.includes("'Payment'")||
    notificationTypeColumn[0].COLUMN_TYPE.includes("'Invoice'")
  )){
    await pool.query("UPDATE notifications SET notification_type='System' WHERE notification_type IN ('Report Issue','Payment','Invoice')");
    await pool.query("ALTER TABLE notifications MODIFY COLUMN notification_type ENUM('Reservation','Maintenance','System','Reminder','Announcement') NOT NULL DEFAULT 'System'");
  }
  try{await pool.query("ALTER TABLE notifications ADD COLUMN priority ENUM('low','normal','high') NOT NULL DEFAULT 'normal'")}catch(e){}
}
async function ensureFeedbackRatingSchema(){
  const columns={
    cleanliness_rating:'INT NULL',
    comfort_environment_rating:'INT NULL',
    reservation_process_rating:'INT NULL'
  };
  for(const [column,definition] of Object.entries(columns)){
    const [existing]=await pool.execute(
      'SELECT 1 FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name=? AND column_name=? LIMIT 1',
      ['feedback',column]
    );
    if(!existing.length) await pool.query(`ALTER TABLE feedback ADD COLUMN ${column} ${definition}`);
  }
}
function makeNo(p){return p+'-'+new Date().toISOString().replace(/[-:TZ.]/g,'').slice(0,14)+'-'+Math.floor(100+Math.random()*900)}
app.use(async(req,res,next)=>{try{res.locals.user=await currentUser(req);next()}catch(e){next(e)}});
app.get(['/','/index.php'],async(req,res)=>{
  const [b]=await pool.query("SELECT b.*,COUNT(DISTINCT r.id) room_count FROM buildings b LEFT JOIN rooms r ON r.building_id=b.id WHERE b.status='active' GROUP BY b.id ORDER BY b.id");
  const [r]=await pool.query("SELECT r.*,b.name building_name FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.status='available' ORDER BY r.id DESC LIMIT 6");
  render(req,res,'index','Home',{buildings:b,rooms:r});
});
app.get('/dashboard.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const user=await currentUser(req);
  if(!user)return res.redirect('/login.php');
  const [[reservationCounts]]=await pool.execute(`SELECT COUNT(*) total,
    COALESCE(SUM(status IN ('pending','approved') AND reservation_date>=CURDATE()),0) upcoming
    FROM reservations WHERE user_id=?`,[user.id]);
  const [upcomingRows]=await pool.execute(`SELECT r.id,r.reservation_no,DATE_FORMAT(r.reservation_date,'%Y-%m-%d') reservation_date,
    TIME_FORMAT(r.start_time,'%H:%i') start_time,TIME_FORMAT(r.end_time,'%H:%i') end_time,r.status,
    rm.name room_name,rm.room_number,b.name building_name
    FROM reservations r JOIN rooms rm ON rm.id=r.room_id JOIN buildings b ON b.id=rm.building_id
    WHERE r.user_id=? AND r.status IN ('pending','approved') AND r.reservation_date>=CURDATE()
    ORDER BY r.reservation_date,r.start_time LIMIT 1`,[user.id]);
  const [recentReservations]=await pool.execute(`SELECT r.id,r.reservation_no,DATE_FORMAT(r.reservation_date,'%Y-%m-%d') reservation_date,
    TIME_FORMAT(r.start_time,'%H:%i') start_time,TIME_FORMAT(r.end_time,'%H:%i') end_time,r.status,
    rm.name room_name,b.name building_name
    FROM reservations r JOIN rooms rm ON rm.id=r.room_id JOIN buildings b ON b.id=rm.building_id
    WHERE r.user_id=? ORDER BY r.id DESC LIMIT 5`,[user.id]);
  render(req,res,'dashboard','Dashboard',{profile:user,stats:{totalReservations:Number(reservationCounts.total||0),upcoming:Number(reservationCounts.upcoming||0)},upcoming:upcomingRows[0]||null,recentReservations});
});
app.get('/profile.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const profile=await currentUser(req);
  if(!profile)return res.redirect('/login.php');
  render(req,res,'profile','Profile',{profile});
});
app.post('/profile.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const name=String(req.body.name||'').trim();
  const email=String(req.body.email||'').trim();
  const department=String(req.body.department||'').trim();
  const yearSection=String(req.body.year_section||'').trim();
  const contactNumber=String(req.body.contact_number||'').trim();
  if(!name||name.length>150||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||department.length>150||yearSection.length>100||contactNumber.length>50){
    flash(req,'error','Check your name, email, department, year and section, and contact number.');
    return res.redirect('/profile.php');
  }
  const [duplicate]=await pool.execute('SELECT id FROM users WHERE email=? AND id<>? LIMIT 1',[email,req.session.user_id]);
  if(duplicate[0]){flash(req,'error','That email address is already in use.');return res.redirect('/profile.php')}
  try{
    await pool.execute('UPDATE users SET name=?,email=?,department=?,year_section=?,contact_number=? WHERE id=?',[name,email,department||null,yearSection||null,contactNumber||null,req.session.user_id]);
    flash(req,'success','Profile updated.');
  }catch(error){
    if(error.code==='ER_DUP_ENTRY'){flash(req,'error','That email address is already in use.');return res.redirect('/profile.php')}
    throw error;
  }
  res.redirect('/profile.php');
});
app.get('/change-password.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const profile=await currentUser(req);
  if(!profile)return res.redirect('/login.php');
  render(req,res,'change-password','Change Password',{profile});
});
app.post('/change-password.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const [users]=await pool.execute('SELECT password_hash FROM users WHERE id=?',[req.session.user_id]);
  const user=users[0];
  const currentPassword=req.body.current_password||'';
  const newPassword=req.body.new_password||'';
  const confirmPassword=req.body.confirm_password||'';
  if(!user||!await bcrypt.compare(currentPassword,user.password_hash)){flash(req,'error','Current password is incorrect.');return res.redirect('/change-password.php')}
  if(newPassword.length<8){flash(req,'error','New password must be at least 8 characters.');return res.redirect('/change-password.php')}
  if(newPassword!==confirmPassword){flash(req,'error','New passwords do not match.');return res.redirect('/change-password.php')}
  await pool.execute('UPDATE users SET password_hash=? WHERE id=?',[await bcrypt.hash(newPassword,10),req.session.user_id]);
  flash(req,'success','Password changed successfully.');
  res.redirect('/profile.php');
});
app.get('/buildings.php',async(req,res)=>{const [b]=await pool.query("SELECT b.*,COUNT(DISTINCT CASE WHEN b.code='CTHBM' THEN CASE WHEN LOWER(TRIM(r.floor)) REGEXP '(^|[^0-9])(1|2)(st|nd)?([^0-9]|$)' OR LOWER(r.floor) LIKE '%ground%' THEN r.id END ELSE r.id END) room_count FROM buildings b LEFT JOIN rooms r ON r.building_id=b.id WHERE b.status='active' GROUP BY b.id ORDER BY b.id");render(req,res,'buildings','Buildings & Rooms',{buildings:b})});
app.get('/building.php',async(req,res)=>{const [b]=await pool.execute("SELECT * FROM buildings WHERE id=? AND status='active'",[+req.query.id||0]);if(!b[0])return res.send('Building not found.');const today=manilaDateToday();const tomorrow=nextIsoDate(today);let [rooms]=await pool.execute(`SELECT r.*,
  (r.status='available' OR (r.status='maintenance' AND EXISTS (SELECT 1 FROM maintenance mx WHERE mx.room_id=r.id AND mx.status IN ('scheduled','ongoing','completed')))) is_reservable,
  EXISTS (SELECT 1 FROM reservations x WHERE x.room_id=r.id AND x.reservation_date=? AND x.status IN ('pending','approved')) has_reservation_tomorrow,
  EXISTS (SELECT 1 FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00')) is_maintenance_now,
  (SELECT DATE_FORMAT(m.start_datetime,'%M %e, %Y') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_start_date,
  (SELECT DATE_FORMAT(m.start_datetime,'%Y-%m-%d') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_start_iso,
  (SELECT DATE_FORMAT(m.start_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_start_time,
  (SELECT DATE_FORMAT(m.end_datetime,'%M %e, %Y') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_end_date,
  (SELECT DATE_FORMAT(m.end_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_end_time,
  (SELECT TIMESTAMPDIFF(MINUTE,m.start_datetime,m.end_datetime) FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_duration
  FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.building_id=? ORDER BY r.room_number,r.id`,[tomorrow,b[0].id]);rooms=filterRoomsByMaxFloor(rooms,maxFloorForBuilding(b[0].code));render(req,res,'building','Building',{b:b[0],rooms,today,floorSections:buildFloorSections(rooms,{maxFloor:maxFloorForBuilding(b[0].code)})})});
app.get('/room.php',async(req,res)=>{const today=manilaDateToday();const tomorrow=nextIsoDate(today);const [r]=await pool.execute(`SELECT r.*,b.name building_name,
  (r.status='available' OR (r.status='maintenance' AND EXISTS (SELECT 1 FROM maintenance mx WHERE mx.room_id=r.id AND mx.status IN ('scheduled','ongoing','completed')))) is_reservable,
  EXISTS (SELECT 1 FROM reservations x WHERE x.room_id=r.id AND x.reservation_date=? AND x.status IN ('pending','approved')) has_reservation_tomorrow,
  EXISTS (SELECT 1 FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00')) is_maintenance_now,
  (SELECT DATE_FORMAT(m.start_datetime,'%M %e, %Y') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_start_date,
  (SELECT DATE_FORMAT(m.start_datetime,'%Y-%m-%d') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_start_iso,
  (SELECT DATE_FORMAT(m.start_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_start_time,
  (SELECT DATE_FORMAT(m.end_datetime,'%M %e, %Y') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_end_date,
  (SELECT DATE_FORMAT(m.end_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_end_time,
  (SELECT TIMESTAMPDIFF(MINUTE,m.start_datetime,m.end_datetime) FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_duration
  FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.id=?`,[tomorrow,+req.query.id||0]);if(!r[0])return res.send('Room not found.');
  const [clock]=await pool.query("SELECT DATE_FORMAT(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00'),'%H:%i') now_time");
  const weekStart=weekStartFor(today);
  const weekEnd=addScheduleDays(weekStart,5);
  const [reservations]=await pool.execute(`SELECT DATE_FORMAT(reservation_date,'%Y-%m-%d') reservation_date,
    start_time,end_time,purpose,status FROM reservations
    WHERE room_id=? AND reservation_date>=? AND reservation_date<? AND status IN ('pending','approved')
    ORDER BY reservation_date,start_time`,[r[0].id,weekStart,weekEnd]);
  const [maintenance]=await pool.execute(`SELECT DATE_FORMAT(start_datetime,'%Y-%m-%d') start_date,
    DATE_FORMAT(start_datetime,'%H:%i') start_time,DATE_FORMAT(end_datetime,'%Y-%m-%d') end_date,
    DATE_FORMAT(end_datetime,'%H:%i') end_time FROM maintenance
    WHERE room_id=? AND status IN ('scheduled','ongoing')
      AND start_datetime<CONCAT(?,' 00:00:00') AND end_datetime>CONCAT(?,' 00:00:00')
    ORDER BY start_datetime`,[r[0].id,weekEnd,weekStart]);
  const schedule=buildRoomWeekSchedule({room:r[0],reservations,maintenance,today,nowTime:clock[0].now_time});
  render(req,res,'room','Room Details',{r:r[0],today,schedule})});
app.get('/search.php',async(req,res)=>{
  if(req.query.require_login==='1'&&!req.session.user_id){flash(req,'error','You must log in first to find available rooms.');return res.redirect('/login.php')}
  const today=manilaDateToday();
  const tomorrow=nextIsoDate(today);
  if(req.query.date&&(!isValidIsoDate(req.query.date)||req.query.date<today)){
    flash(req,'error','Choose today or a future date to search availability.');
    return res.redirect('/search.php');
  }
  const [buildings]=await pool.query("SELECT * FROM buildings WHERE status='active' ORDER BY name");
  const date=req.query.date||today;
  const searched=req.query.searched==='1';
  const start=searched?String(req.query.start_time||'').trim():'';
  const end=searched?String(req.query.end_time||'').trim():'';
  if(searched&&(!isValidAvailabilityTime(start)||!isValidAvailabilityTime(end)||start>=end)){
    flash(req,'error','Choose a valid start and end time. The end time must be later than the start time.');
    return res.redirect('/search.php');
  }
  const capacityInput=String(req.query.capacity||'').trim();
  const parsedCapacity=Number(capacityInput);
  const capacity=Number.isInteger(parsedCapacity)&&parsedCapacity>0?parsedCapacity:null;
  const building=+(req.query.building_id||0);
  const roomId=Number.parseInt(String(req.query.room_id||''),10)||0;
  const search=(req.query.q||'').trim();
  const spaceType=['room','laboratory'].includes(req.query.type)?req.query.type:'all';
  let rooms=[];
  if(searched){
  let sql=`SELECT r.*,b.name building_name,
    EXISTS (SELECT 1 FROM reservations x WHERE x.room_id=r.id AND x.reservation_date=? AND x.status IN ('pending','approved') AND x.start_time<? AND x.end_time>?) is_reserved,
    EXISTS (SELECT 1 FROM reservations x WHERE x.room_id=r.id AND x.reservation_date=? AND x.status IN ('pending','approved')) has_reservation_tomorrow,
    EXISTS (SELECT 1 FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<CONCAT(?,' ',?) AND m.end_datetime>CONCAT(?,' ',?)) is_maintenance,
    EXISTS (SELECT 1 FROM maintenance active_m WHERE active_m.room_id=r.id AND active_m.status IN ('scheduled','ongoing') AND active_m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND active_m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00')) is_maintenance_now,
    (SELECT DATE_FORMAT(m.start_datetime,'%M %e, %Y') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<CONCAT(?,' ',?) AND m.end_datetime>CONCAT(?,' ',?) ORDER BY m.start_datetime LIMIT 1) maintenance_start_date,
    (SELECT DATE_FORMAT(m.start_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<CONCAT(?,' ',?) AND m.end_datetime>CONCAT(?,' ',?) ORDER BY m.start_datetime LIMIT 1) maintenance_start_time,
    (SELECT DATE_FORMAT(m.end_datetime,'%M %e, %Y') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<CONCAT(?,' ',?) AND m.end_datetime>CONCAT(?,' ',?) ORDER BY m.start_datetime LIMIT 1) maintenance_end_date,
    (SELECT DATE_FORMAT(m.end_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<CONCAT(?,' ',?) AND m.end_datetime>CONCAT(?,' ',?) ORDER BY m.start_datetime LIMIT 1) maintenance_end_time,
    (SELECT TIMESTAMPDIFF(MINUTE,m.start_datetime,m.end_datetime) FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<CONCAT(?,' ',?) AND m.end_datetime>CONCAT(?,' ',?) ORDER BY m.start_datetime LIMIT 1) maintenance_duration
    ,(SELECT DATE_FORMAT(m.start_datetime,'%Y-%m-%d') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY m.start_datetime LIMIT 1) next_maintenance_start_iso
    ,(SELECT DATE_FORMAT(m.start_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY m.start_datetime LIMIT 1) next_maintenance_start_time
    FROM rooms r JOIN buildings b ON b.id=r.building_id
    WHERE (r.status='available' OR (r.status='maintenance' AND EXISTS (SELECT 1 FROM maintenance mx WHERE mx.room_id=r.id AND mx.status IN ('scheduled','ongoing','completed'))))
      AND b.status='active' AND r.operating_start<=? AND r.operating_end>=?
      `;
  const maintenanceRange=[date,end,date,start];
  const params=[date,end,start,tomorrow,...maintenanceRange,...maintenanceRange,...maintenanceRange,...maintenanceRange,...maintenanceRange,...maintenanceRange,start,end];
  if(capacity){sql+=' AND r.capacity>=?';params.push(capacity)}
  if(building){sql+=' AND r.building_id=?';params.push(building)}
  if(roomId){sql+=' AND r.id=?';params.push(roomId)}
  if(spaceType==='laboratory')sql+=" AND LOWER(COALESCE(r.room_type,'')) LIKE '%laboratory%'";
  else if(spaceType==='room')sql+=" AND LOWER(COALESCE(r.room_type,'')) NOT LIKE '%laboratory%'";
  if(search){sql+=' AND (r.name LIKE ? OR r.room_number LIKE ? OR b.name LIKE ?)';const pattern=`%${search}%`;params.push(pattern,pattern,pattern)}
  const [results]=await pool.execute(sql+' ORDER BY b.name,r.name,r.room_number',params);
  rooms=results;
  }else{
    let sql=`SELECT r.*,b.name building_name,
      EXISTS (SELECT 1 FROM reservations x WHERE x.room_id=r.id AND x.reservation_date=? AND x.status IN ('pending','approved')) has_reservation_tomorrow,
      EXISTS (SELECT 1 FROM maintenance active_m WHERE active_m.room_id=r.id AND active_m.status IN ('scheduled','ongoing') AND active_m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND active_m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00')) is_maintenance,
      (SELECT DATE_FORMAT(m.start_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY m.start_datetime LIMIT 1) maintenance_start_time,
      (SELECT DATE_FORMAT(m.end_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY m.start_datetime LIMIT 1) maintenance_end_time,
      (SELECT DATE_FORMAT(m.start_datetime,'%Y-%m-%d') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY m.start_datetime LIMIT 1) next_maintenance_start_iso,
      (SELECT DATE_FORMAT(m.start_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY m.start_datetime LIMIT 1) next_maintenance_start_time
      FROM rooms r JOIN buildings b ON b.id=r.building_id
      WHERE (r.status='available' OR (r.status='maintenance' AND EXISTS (SELECT 1 FROM maintenance mx WHERE mx.room_id=r.id AND mx.status IN ('scheduled','ongoing','completed'))))
        AND b.status='active'`;
    const params=[tomorrow];
    if(capacity){sql+=' AND r.capacity>=?';params.push(capacity)}
    if(building){sql+=' AND r.building_id=?';params.push(building)}
    if(roomId){sql+=' AND r.id=?';params.push(roomId)}
    if(spaceType==='laboratory')sql+=" AND LOWER(COALESCE(r.room_type,'')) LIKE '%laboratory%'";
    else if(spaceType==='room')sql+=" AND LOWER(COALESCE(r.room_type,'')) NOT LIKE '%laboratory%'";
    if(search){sql+=' AND (r.name LIKE ? OR r.room_number LIKE ? OR b.name LIKE ?)';const pattern=`%${search}%`;params.push(pattern,pattern,pattern)}
    const [results]=await pool.execute(sql+' ORDER BY b.name,r.name,r.room_number',params);
    rooms=results;
  }
  render(req,res,'search','Availability',{buildings,date,today,start,end,searched,capacity,building,roomId,search,spaceType,rooms});
});
app.get('/login.php',async(req,res)=>{if(req.session.user_id){const u=await currentUser(req);if(u&&['admin','staff'].includes(u.role)) return res.redirect('/admin/index.php');if(u) return res.redirect('/dashboard.php');}render(req,res,'login','Login',{is_admin:false,form_action:'/login.php',title_label:'Login',google_login_enabled:Boolean(googleOAuthConfig())});});
app.post('/login.php',async(req,res,next)=>{
  try{
    const [u]=await pool.execute("SELECT * FROM users WHERE email=? AND status='active'",[(req.body.email||'').trim()]);
    if(!u[0]||!await bcrypt.compare(req.body.password||'',u[0].password_hash)){
      flash(req,'error','Invalid email or password.');
      return res.redirect('/login.php');
    }
    await new Promise((resolve,reject)=>req.session.regenerate(error=>error?reject(error):resolve()));
    req.session.user_id=u[0].id;
    await audit(req,'login','User logged in');
    await new Promise((resolve,reject)=>req.session.save(error=>error?reject(error):resolve()));
    return res.redirect(['admin','staff'].includes(u[0].role)?'/admin/index.php':'/dashboard.php');
  }catch(error){next(error)}
});
app.get('/auth/google',async(req,res,next)=>{
  const config=googleOAuthConfig();
  if(!config){flash(req,'error','Google sign-in is not configured.');return res.redirect('/login.php')}
  try{
    const state=crypto.randomBytes(32).toString('base64url');
    const codeVerifier=crypto.randomBytes(32).toString('base64url');
    req.session.googleOAuth={state,codeVerifier,createdAt:Date.now()};
    res.redirect(createGoogleAuthorizationUrl({...config,state,codeVerifier}));
  }catch(error){next(error)}
});
app.get('/auth/google/callback',async(req,res)=>{
  const config=googleOAuthConfig();
  const pending=req.session.googleOAuth;
  delete req.session.googleOAuth;
  const returnedState=typeof req.query.state==='string'?Buffer.from(req.query.state):Buffer.alloc(0);
  const expectedState=Buffer.from(pending?.state||'');
  const stateMatches=returnedState.length===expectedState.length&&expectedState.length>0&&crypto.timingSafeEqual(returnedState,expectedState);
  if(!config||!pending||!stateMatches||Date.now()-pending.createdAt>10*60*1000){
    flash(req,'error','Google sign-in could not be verified. Please try again.');
    return res.redirect('/login.php');
  }
  if(req.query.error||typeof req.query.code!=='string'){
    flash(req,'error','Google sign-in was cancelled or could not be completed.');
    return res.redirect('/login.php');
  }
  try{
    const profile=await fetchGoogleProfile({...config,code:req.query.code,codeVerifier:pending.codeVerifier});
    let [users]=await pool.execute('SELECT * FROM users WHERE email=? LIMIT 1',[profile.email]);
    let user=users[0];
    if(!user){
      try{
        const passwordHash=await bcrypt.hash(crypto.randomBytes(32).toString('base64url'),10);
        const [result]=await pool.execute(
          "INSERT INTO users(name,user_code,email,password_hash,role,department,contact_number,status) VALUES(?,NULL,?,?, 'student',NULL,NULL,'active')",
          [profile.name,profile.email,passwordHash]
        );
        user={id:result.insertId,role:'student',status:'active'};
      }catch(error){
        if(error.code!=='ER_DUP_ENTRY')throw error;
        [users]=await pool.execute('SELECT * FROM users WHERE email=? LIMIT 1',[profile.email]);
        user=users[0];
      }
    }
    if(!user||user.status!=='active'){
      flash(req,'error','This account is inactive. Contact an administrator for assistance.');
      return res.redirect('/login.php');
    }
    if(['admin','staff'].includes(user.role)){
      flash(req,'error','Google sign-in is for student and faculty accounts. Use the administrator login page.');
      return res.redirect('/login.php');
    }
    await new Promise((resolve,reject)=>req.session.regenerate(error=>error?reject(error):resolve()));
    req.session.user_id=user.id;
    await audit(req,'login','User signed in with Google');
    res.redirect('/dashboard.php');
  }catch(error){
    if(req.session?.user_id)delete req.session.user_id;
    console.error('Google sign-in failed:',error.message);
    flash(req,'error','Google sign-in could not be completed. Please try again.');
    res.redirect('/login.php');
  }
});
app.get('/admin/login.php',async(req,res)=>{if(req.session.user_id){const u=await currentUser(req);if(u&&['admin','staff'].includes(u.role)) return res.redirect('/admin/index.php');if(u)flash(req,'error','This account does not have admin access. Sign in with an admin or staff account.');}render(req,res,'login','Admin Login',{is_admin:true,form_action:'/admin/login.php',title_label:'Admin Login'});});
app.post('/admin/login.php',async(req,res,next)=>{
  try{
    const [u]=await pool.execute("SELECT * FROM users WHERE email=? AND status='active' AND role IN ('admin','staff')",[(req.body.email||'').trim()]);
    if(!u[0]||!await bcrypt.compare(req.body.password||'',u[0].password_hash)){
      flash(req,'error','Invalid admin email or password.');
      return res.redirect('/admin/login.php');
    }
    await new Promise((resolve,reject)=>req.session.regenerate(error=>error?reject(error):resolve()));
    req.session.user_id=u[0].id;
    await audit(req,'login','Admin logged in');
    await new Promise((resolve,reject)=>req.session.save(error=>error?reject(error):resolve()));
    return res.redirect('/admin/index.php');
  }catch(error){next(error)}
});
app.get('/register.php',(req,res)=>{
  const pending=req.session.pendingRegistration;
  if(pending&&pending.challenge.expiresAt>Date.now())return res.redirect('/register/verify.php');
  delete req.session.pendingRegistration;
  render(req,res,'register','Register');
});
app.post('/register.php',async(req,res)=>{
  const name=String(req.body.name||'').trim();
  const user_code=String(req.body.user_code||'').trim();
  const email=String(req.body.email||'').trim().toLowerCase();
  const contact_number=String(req.body.contact_number||'').trim();
  const role_input=String(req.body.role||'').trim();
  const department=String(req.body.department||'').trim();
  const password=String(req.body.password||'');
  const confirm_password=String(req.body.confirm_password||'');
  const allowed_roles=['student','faculty'];
  if(!allowed_roles.includes(role_input)){flash(req,'error','Choose Student or Faculty as your user type.');return res.redirect('/register.php')}
  if(!name||name.length>150||!user_code||user_code.length>80||!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)||email.length>150||!contact_number||contact_number.length>50||!department||department.length>150||Buffer.byteLength(password,'utf8')<8||Buffer.byteLength(password,'utf8')>72){flash(req,'error','Check all required fields. Password must be 8 to 72 bytes long.');return res.redirect('/register.php')}
  if(password!==confirm_password){flash(req,'error','Passwords do not match.');return res.redirect('/register.php')}
  if(!req.body.agree_terms){flash(req,'error','You must agree to the Terms & Conditions and Privacy Policy.');return res.redirect('/register.php')}

  try{
    const [existing]=await pool.execute('SELECT id FROM users WHERE email=? LIMIT 1',[email]);
    if(existing[0]){flash(req,'error','That email address is already in use.');return res.redirect('/register.php')}

    const {code,challenge}=createVerificationChallenge(email,sessionSecret);
    req.session.pendingRegistration={
      name,
      user_code,
      email,
      password_hash:await bcrypt.hash(password,10),
      role:role_input,
      department,
      contact_number,
      challenge
    };
    try{
      await sendRegistrationVerificationEmail({to:email,code});
    }catch(error){
      delete req.session.pendingRegistration;
      if(error.code==='SMTP_NOT_CONFIGURED'){
        flash(req,'error','Email verification is not configured. Please contact an administrator.');
      }else{
        console.error('Registration verification email failed:',error.message);
        flash(req,'error','We could not send a verification code. Check the email address or try again later.');
      }
      return res.redirect('/register.php');
    }
    return res.redirect('/register/verify.php');
  }catch(error){
    console.error('Registration verification setup failed:',error.message);
    flash(req,'error','Could not start registration. Please try again later.');
    return res.redirect('/register.php');
  }
});
app.get('/register/verify.php',(req,res)=>{
  const pending=req.session.pendingRegistration;
  if(!pending){flash(req,'error','Start registration to request a verification code.');return res.redirect('/register.php')}
  if(pending.challenge.expiresAt<=Date.now()){
    delete req.session.pendingRegistration;
    flash(req,'error','Your verification code expired. Please register again.');
    return res.redirect('/register.php');
  }
  render(req,res,'register-verify','Verify your email',{
    form_action:'/register/verify.php',
    email:pending.email,
    canResend:pending.challenge.resends<3&&Date.now()-pending.challenge.lastSentAt>=60_000
  });
});
app.post('/register/verify.php',async(req,res,next)=>{
  const pending=req.session.pendingRegistration;
  if(!pending){flash(req,'error','Start registration to request a verification code.');return res.redirect('/register.php')}

  const verification=checkVerificationCode(pending.challenge,pending.email,req.body.code,sessionSecret);
  if(verification==='expired'||verification==='locked'){
    delete req.session.pendingRegistration;
    flash(req,'error',verification==='expired'?'Your verification code expired. Please register again.':'Too many incorrect codes. Please register again.');
    return res.redirect('/register.php');
  }
  if(verification==='invalid'){
    flash(req,'error','That code is incorrect. Check your email and try again.');
    return res.redirect('/register/verify.php');
  }

  try{
    await pool.execute(
      'INSERT INTO users(name,user_code,email,password_hash,role,department,contact_number) VALUES(?,?,?,?,?,?,?)',
      [pending.name,pending.user_code,pending.email,pending.password_hash,pending.role,pending.department,pending.contact_number]
    );
    delete req.session.pendingRegistration;
    flash(req,'success','Email verified and account created. You can now log in.');
    return res.redirect('/login.php');
  }catch(error){
    if(error.code==='ER_DUP_ENTRY'){
      delete req.session.pendingRegistration;
      flash(req,'error','That email address or ID is already in use. Please register with different information.');
      return res.redirect('/register.php');
    }
    return next(error);
  }
});
app.post('/register/verify/resend.php',async(req,res)=>{
  const pending=req.session.pendingRegistration;
  if(!pending){flash(req,'error','Start registration to request a verification code.');return res.redirect('/register.php')}
  const challenge=pending.challenge;
  if(challenge.expiresAt<=Date.now()){
    delete req.session.pendingRegistration;
    flash(req,'error','Your verification code expired. Please register again.');
    return res.redirect('/register.php');
  }
  if(Date.now()-challenge.lastSentAt<60_000){
    flash(req,'error','Please wait a minute before requesting another code.');
    return res.redirect('/register/verify.php');
  }
  if(challenge.resends>=3){
    flash(req,'error','You have reached the code resend limit. Please register again.');
    return res.redirect('/register/verify.php');
  }
  try{
    const {code,challenge:renewedChallenge}=createVerificationChallenge(pending.email,sessionSecret);
    renewedChallenge.resends=challenge.resends+1;
    pending.challenge=renewedChallenge;
    await sendRegistrationVerificationEmail({to:pending.email,code});
    flash(req,'success','A new verification code has been sent.');
    return res.redirect('/register/verify.php');
  }catch(error){
    pending.challenge=challenge;
    console.error('Registration verification resend failed:',error.message);
    flash(req,'error','We could not send another code. Please try again later.');
    return res.redirect('/register/verify.php');
  }
});
app.post('/logout.php',(req,res,next)=>req.session.destroy(error=>error?next(error):res.redirect('/index.php')));
app.post('/waitlist.php',async(req,res)=>{
  if(!login(req,res))return;
  const roomId=Number.parseInt(String(req.body.room_id||''),10)||0;
  const date=String(req.body.reservation_date||'');
  const start=String(req.body.start_time||'');
  const end=String(req.body.end_time||'');
  const returnTo=`/room.php?id=${roomId}`;
  if(!roomId||!isValidIsoDate(date)||date<manilaDateToday()||!isValidAvailabilityTime(start)||!isValidAvailabilityTime(end)||start>=end){
    flash(req,'error','Choose a valid date and time to join the waitlist.');
    return res.redirect(returnTo);
  }
  const connection=await pool.getConnection();
  try{
    await connection.beginTransaction();
    const [rooms]=await connection.execute(`SELECT r.id,r.operating_start,r.operating_end,r.status,b.status building_status,
      DATE_FORMAT(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00'),'%H:%i') local_time,
      EXISTS (SELECT 1 FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing','completed')) has_maintenance
      FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.id=? FOR UPDATE`,[roomId]);
    const room=rooms[0];
    if(!room||room.building_status!=='active'||(room.status!=='available'&&!(room.status==='maintenance'&&room.has_maintenance))||start<String(room.operating_start).slice(0,5)||end>String(room.operating_end).slice(0,5)){
      await connection.rollback();
      flash(req,'error','That room or time is no longer available.');
      return res.redirect(returnTo);
    }
    if(date===manilaDateToday()&&start<=room.local_time){
      await connection.rollback();
      flash(req,'error','That slot has already started. Choose a future time.');
      return res.redirect(returnTo);
    }
    const [taken]=await connection.execute(`SELECT id FROM reservations
      WHERE room_id=? AND reservation_date=? AND status IN ('pending','approved')
        AND start_time<? AND end_time>? LIMIT 1`,[roomId,date,end,start]);
    const [maintenance]=await connection.execute(`SELECT id FROM maintenance
      WHERE room_id=? AND status IN ('scheduled','ongoing')
        AND start_datetime<CONCAT(?,' ',?) AND end_datetime>CONCAT(?,' ',?) LIMIT 1`,
      [roomId,date,end,date,start]);
    if(!taken[0]||maintenance[0]){
      await connection.rollback();
      flash(req,'error','That slot is no longer taken. Refresh the room schedule and book an available time.');
      return res.redirect(returnTo);
    }
    await connection.execute(`INSERT INTO reservation_waitlist
      (user_id,room_id,reservation_date,start_time,end_time,status)
      VALUES(?,?,?,?,?,'waiting')
      ON DUPLICATE KEY UPDATE status='waiting',notified_at=NULL,created_at=CURRENT_TIMESTAMP`,
      [req.session.user_id,roomId,date,start,end]);
    await connection.commit();
  }catch(error){
    await connection.rollback();
    throw error;
  }finally{
    connection.release();
  }
  flash(req,'success','You joined the waitlist. We will notify you if this time becomes available.');
  res.redirect(returnTo);
});
app.get('/reserve.php',async(req,res)=>{if(!login(req,res)) return;const today=manilaDateToday();const tomorrow=nextIsoDate(today);const reservationQuery=availabilityReservationPrefill(req.query,today);const [room]=await pool.execute(`SELECT r.*,b.name building_name,
  EXISTS (SELECT 1 FROM reservations x WHERE x.room_id=r.id AND x.reservation_date=? AND x.status IN ('pending','approved')) has_reservation_tomorrow,
  EXISTS (SELECT 1 FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00')) is_maintenance_now,
  (SELECT DATE_FORMAT(m.start_datetime,'%M %e, %Y') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_start_date,
  (SELECT DATE_FORMAT(m.start_datetime,'%Y-%m-%d') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_start_iso,
  (SELECT DATE_FORMAT(m.start_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_start_time,
  (SELECT DATE_FORMAT(m.end_datetime,'%M %e, %Y') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_end_date,
  (SELECT DATE_FORMAT(m.end_datetime,'%l:%i %p') FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_end_time,
  (SELECT TIMESTAMPDIFF(MINUTE,m.start_datetime,m.end_datetime) FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing') AND m.end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') ORDER BY CASE WHEN m.start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') THEN 0 ELSE 1 END,m.start_datetime LIMIT 1) maintenance_duration
  FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.id=? AND (r.status='available' OR (r.status='maintenance' AND EXISTS (SELECT 1 FROM maintenance mx WHERE mx.room_id=r.id AND mx.status IN ('scheduled','ongoing','completed'))))`,[tomorrow,+(req.query.room_id||0)]);if(!room[0])return res.send('Room is unavailable.');render(req,res,'reserve','New Reservation',{room:room[0],room_id:room[0].id,query:reservationQuery,today})});
app.post('/reserve.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const room_id=+req.body.room_id;
  const [rr]=await pool.execute("SELECT r.*,b.name building_name,EXISTS (SELECT 1 FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing','completed')) has_maintenance,DATE_FORMAT(CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00'),'%H:%i') local_time FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.id=?",[room_id]);
  const room=rr[0];
  const {reservation_date:date,start_time:start,end_time:end}=req.body;
  const peopleInput=String(req.body.people_count||'').trim();
  const people=peopleInput===''?null:Number(peopleInput);
  const timeMinutes=value=>{
    const match=String(value||'').match(/^(\d{1,2}):(\d{2})/);
    if(!match)return NaN;
    const hours=Number(match[1]),minutes=Number(match[2]);
    return hours<24&&minutes<60?hours*60+minutes:NaN;
  };
  let validationError='';
  if(!room) validationError='The selected room could not be found.';
  else if(room.status!=='available'&&!(room.status==='maintenance'&&room.has_maintenance)) validationError='This room is not available for reservation.';
  else if(!isValidIsoDate(date)||date<manilaDateToday()) validationError='Choose today or a future reservation date.';
  else if(!peopleInput||!Number.isInteger(people)||people<1||people>Number(room.capacity)) validationError=`Enter a number of students or users between 1 and ${room.capacity}.`;
  else if(!start||!end) validationError='Enter both a start time and an end time.';
  else if(!Number.isFinite(timeMinutes(start))||!Number.isFinite(timeMinutes(end))||timeMinutes(start)>=timeMinutes(end)) validationError='Choose a valid start and end time. The end time must be later than the start time.';
  else if(date===manilaDateToday()&&timeMinutes(start)<=timeMinutes(room.local_time)) validationError='Choose a start time that has not already passed.';
  else if(timeMinutes(start)<timeMinutes(room.operating_start)||timeMinutes(end)>timeMinutes(room.operating_end)) validationError=`This room operates from ${String(room.operating_start).slice(0,5)} to ${String(room.operating_end).slice(0,5)}.`;

  if(!validationError){
    const [maintenanceConflicts]=await pool.execute("SELECT DATE_FORMAT(start_datetime,'%b %e, %Y %l:%i %p') maintenance_start,DATE_FORMAT(end_datetime,'%b %e, %Y %l:%i %p') maintenance_end FROM maintenance WHERE room_id=? AND status IN ('scheduled','ongoing') AND start_datetime<CONCAT(?,' ',?) AND end_datetime>CONCAT(?,' ',?) ORDER BY start_datetime LIMIT 1",[room_id,date,end,date,start]);
    if(maintenanceConflicts[0]) validationError=`This room is under maintenance from ${maintenanceConflicts[0].maintenance_start} to ${maintenanceConflicts[0].maintenance_end}. Choose another time.`;
  }
  if(!validationError){
    const [conflicts]=await pool.execute("SELECT COUNT(*) n FROM reservations WHERE room_id=? AND reservation_date=? AND status IN ('pending','approved') AND start_time<? AND end_time>?",[room_id,date,end,start]);
    if(conflicts[0].n>0) validationError='This room already has a pending or approved reservation during that time. Choose another time.';
  }
  const rejectReservation=message=>{
    flash(req,'error',message);
    const query=new URLSearchParams({room_id:String(room_id)});
    if(date)query.set('date',date);
    if(start)query.set('start_time',start);
    if(end)query.set('end_time',end);
    if(peopleInput)query.set('people_count',peopleInput);
    return res.redirect('/reserve.php?'+query.toString());
  };
  if(validationError){
    return rejectReservation(validationError);
  }

  const no=makeNo('RES');
  const conn=await pool.getConnection();
  let reservationId;
  try{
    await conn.beginTransaction();
    const [lockedRooms]=await conn.execute(`SELECT r.status,r.capacity,r.operating_start,r.operating_end,b.status building_status,
      EXISTS (SELECT 1 FROM maintenance m WHERE m.room_id=r.id AND m.status IN ('scheduled','ongoing','completed')) has_maintenance
      FROM rooms r JOIN buildings b ON b.id=r.building_id WHERE r.id=? FOR UPDATE`,[room_id]);
    const lockedRoom=lockedRooms[0];
    if(!lockedRoom||lockedRoom.building_status!=='active'||(lockedRoom.status!=='available'&&!(lockedRoom.status==='maintenance'&&lockedRoom.has_maintenance))){
      const error=new Error('This room is no longer available for reservation.');
      error.code='RESERVATION_CONFLICT';
      throw error;
    }
    if(people>Number(lockedRoom.capacity)||timeMinutes(start)<timeMinutes(lockedRoom.operating_start)||timeMinutes(end)>timeMinutes(lockedRoom.operating_end)){
      const error=new Error('The room capacity or operating hours changed. Review the reservation details and try again.');
      error.code='RESERVATION_CONFLICT';
      throw error;
    }
    const [lockedMaintenance]=await conn.execute("SELECT DATE_FORMAT(start_datetime,'%b %e, %Y %l:%i %p') maintenance_start,DATE_FORMAT(end_datetime,'%b %e, %Y %l:%i %p') maintenance_end FROM maintenance WHERE room_id=? AND status IN ('scheduled','ongoing') AND start_datetime<CONCAT(?,' ',?) AND end_datetime>CONCAT(?,' ',?) ORDER BY start_datetime LIMIT 1",[room_id,date,end,date,start]);
    if(lockedMaintenance[0]){
      const error=new Error(`This room is under maintenance from ${lockedMaintenance[0].maintenance_start} to ${lockedMaintenance[0].maintenance_end}. Choose another time.`);
      error.code='RESERVATION_CONFLICT';
      throw error;
    }
    const [lockedConflicts]=await conn.execute("SELECT COUNT(*) n FROM reservations WHERE room_id=? AND reservation_date=? AND status IN ('pending','approved') AND start_time<? AND end_time>?",[room_id,date,end,start]);
    if(Number(lockedConflicts[0].n)>0){
      const error=new Error('This room already has a pending or approved reservation during that time. Choose another time.');
      error.code='RESERVATION_CONFLICT';
      throw error;
    }
    const [result]=await conn.execute('INSERT INTO reservations(reservation_no,user_id,room_id,reservation_date,start_time,end_time,purpose,activity,people_count,subject_course,instructor,department,special_requirements) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',[no,req.session.user_id,room_id,date,start,end,req.body.purpose,null,people,req.body.subject_course||null,req.body.instructor||null,req.body.department||null,null]);
    reservationId=result.insertId;
    await conn.execute(`UPDATE reservation_waitlist SET status='fulfilled'
      WHERE user_id=? AND room_id=? AND reservation_date=? AND status IN ('waiting','notified')
        AND start_time>=? AND end_time<=?`,
      [req.session.user_id,room_id,date,start,end]);
    await conn.execute(`UPDATE reservation_waitlist SET status='waiting',notified_at=NULL
      WHERE user_id<>? AND room_id=? AND reservation_date=? AND status='notified'
        AND start_time<? AND end_time>?`,
      [req.session.user_id,room_id,date,end,start]);
    await conn.commit();
  }catch(error){
    await conn.rollback();
    if(error.code==='RESERVATION_CONFLICT')return rejectReservation(error.message);
    throw error;
  }finally{conn.release()}
  await audit(req,'reservation_created',no);
  await notifyUser(req.session.user_id,'Reservation submitted',`Your reservation ${no} is pending approval.`, 'Reservation');
  flash(req,'success','Reservation done! Please wait for admin approval.');
  res.redirect('/reservations.php');
});
app.get('/reservations.php',async(req,res)=>{if(!req.session.user_id)return res.redirect('/login.php');const [rows]=await pool.execute("SELECT r.*,DATE_FORMAT(r.reservation_date,'%Y-%m-%d') reservation_date_display,rm.name room_name,rm.room_number,b.name building_name,EXISTS(SELECT 1 FROM feedback f WHERE f.user_id=r.user_id AND f.reservation_id=r.id) has_feedback,EXISTS(SELECT 1 FROM issue_reports ir WHERE ir.user_id=r.user_id AND ir.reservation_id=r.id) has_issue_report,(SELECT ir.status FROM issue_reports ir WHERE ir.user_id=r.user_id AND ir.reservation_id=r.id ORDER BY ir.id DESC LIMIT 1) issue_report_status FROM reservations r JOIN rooms rm ON rm.id=r.room_id JOIN buildings b ON b.id=rm.building_id WHERE r.user_id=? ORDER BY r.reservation_date DESC,r.start_time DESC",[req.session.user_id]);render(req,res,'reservations','My Reservations',{rows})});
app.post('/reservations.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const [reservations]=await pool.execute(`SELECT room_id,DATE_FORMAT(reservation_date,'%Y-%m-%d') reservation_date
    FROM reservations WHERE id=? AND user_id=? AND status IN ('pending','approved') AND reservation_date>=CURDATE()`,
    [+req.body.id||0,req.session.user_id]);
  const [result]=await pool.execute("UPDATE reservations SET status='cancelled' WHERE id=? AND user_id=? AND status IN ('pending','approved') AND reservation_date >= CURDATE()",[+req.body.id||0,req.session.user_id]);
  if(result.affectedRows&&reservations[0])await notifyAvailableWaitlistSlots(reservations[0].room_id,reservations[0].reservation_date);
  flash(req,'success','Reservation cancelled.');res.redirect('/reservations.php')
});
app.get('/report-issue.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const reservationId=Number.parseInt(String(req.query.reservation_id||''),10)||0;
  if(!reservationId){flash(req,'error','Choose a completed reservation from My Reservations before reporting an issue.');return res.redirect('/reservations.php')}
  const [rows]=await pool.execute("SELECT r.*,rm.name room_name,rm.room_number,b.name building_name FROM reservations r JOIN rooms rm ON rm.id=r.room_id JOIN buildings b ON b.id=rm.building_id WHERE r.id=? AND r.user_id=? AND r.status='completed'",[reservationId,req.session.user_id]);
  if(!rows[0])return res.status(404).send('Completed reservation not found.');
  const [reports]=await pool.execute('SELECT id,title,description,priority,status,created_at FROM issue_reports WHERE user_id=? AND reservation_id=? ORDER BY id DESC LIMIT 1',[req.session.user_id,reservationId]);
  render(req,res,'report-issue',reports[0]?'Issue Report Status':'Report an Issue',{reservation:rows[0],issueReport:reports[0]||null});
});
app.post('/report-issue.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const reservationId=Number.parseInt(String(req.body.reservation_id||''),10)||0;
  const connection=await pool.getConnection();
  let transactionStarted=false;
  try{
    await connection.beginTransaction();
    transactionStarted=true;
    const [reservations]=await connection.execute("SELECT id,room_id FROM reservations WHERE id=? AND user_id=? AND status='completed' FOR UPDATE",[reservationId,req.session.user_id]);
    if(!reservations[0]){
      await connection.rollback();
      transactionStarted=false;
      return res.status(403).send('Only completed reservations can be reported.');
    }
    const [existing]=await connection.execute('SELECT id FROM issue_reports WHERE user_id=? AND reservation_id=? LIMIT 1',[req.session.user_id,reservationId]);
    if(existing[0]){
      await connection.rollback();
      transactionStarted=false;
      flash(req,'error','You have already submitted an issue report for this reservation.');
      return res.redirect('/reservations.php');
    }
    const [issueResult]=await connection.execute(
      'INSERT INTO issue_reports(user_id,reservation_id,room_id,title,description,priority) VALUES(?,?,?,?,?,?)',
      [req.session.user_id,reservationId,reservations[0].room_id,req.body.title||'Reservation issue',req.body.description,req.body.priority||'normal']
    );
    const issueId=issueResult.insertId;
    const [admins]=await connection.execute("SELECT id FROM users WHERE status='active' AND role IN ('admin','staff')");
    const [reporter]=await connection.execute('SELECT name FROM users WHERE id=?',[req.session.user_id]);
    const [room]=await connection.execute('SELECT name,room_number FROM rooms WHERE id=?',[reservations[0].room_id]);
    const notificationTitle=`New issue report ISS-${issueId}`;
    const notificationMessage=`${reporter[0]?.name||'A user'} reported an issue for ${room[0]?.name||'a room'}${room[0]?.room_number?` (Room ${room[0].room_number})`:''}. Open Issues & Feedback to view the full report.`;
    const notificationPriority=['high','urgent'].includes(req.body.priority)?'high':req.body.priority==='low'?'low':'normal';
    for(const admin of admins){
      await connection.execute(
        'INSERT INTO notifications(user_id,title,message,notification_type,priority,is_read) VALUES(?,?,?,?,?,0)',
        [admin.id,notificationTitle,notificationMessage,'System',notificationPriority]
      );
    }
    await connection.commit();
    transactionStarted=false;
  }catch(error){
    if(transactionStarted)await connection.rollback();
    throw error;
  }finally{
    connection.release();
  }
  flash(req,'success','Issue report submitted to maintenance.');
  res.redirect(`/report-issue.php?reservation_id=${reservationId}`);
});
app.get('/reservation.php',async(req,res)=>{if(!req.session.user_id)return res.redirect('/login.php');const u=await currentUser(req);let sql="SELECT r.*,DATE_FORMAT(r.reservation_date,'%Y-%m-%d') reservation_date_display,rm.name room_name,rm.room_number,b.name building_name,u.name user_name,u.email,EXISTS(SELECT 1 FROM feedback f WHERE f.user_id=r.user_id AND f.reservation_id=r.id) has_feedback,EXISTS(SELECT 1 FROM issue_reports ir WHERE ir.user_id=r.user_id AND ir.reservation_id=r.id) has_issue_report,(SELECT ir.status FROM issue_reports ir WHERE ir.user_id=r.user_id AND ir.reservation_id=r.id ORDER BY ir.id DESC LIMIT 1) issue_report_status FROM reservations r JOIN rooms rm ON rm.id=r.room_id JOIN buildings b ON b.id=rm.building_id JOIN users u ON u.id=r.user_id WHERE r.id=?",p=[+req.query.id||0];if(!['admin','staff'].includes(u.role)){sql+=' AND r.user_id=?';p.push(req.session.user_id)}const [rows]=await pool.execute(sql,p);if(!rows[0])return res.send('Reservation not found.');const [issueReports]=await pool.execute('SELECT id,title,description,priority,status,created_at FROM issue_reports WHERE reservation_id=? ORDER BY id DESC LIMIT 1',[rows[0].id]);render(req,res,'reservation','Reservation Details',{r:rows[0],issueReport:issueReports[0]||null,isAdmin:['admin','staff'].includes(u.role)})});
app.get('/notifications.php',async(req,res)=>{if(!req.session.user_id)return res.redirect('/login.php');const [rows]=await pool.execute('SELECT * FROM notifications WHERE user_id=? ORDER BY id DESC',[req.session.user_id]);await pool.execute('UPDATE notifications SET is_read=1 WHERE user_id=?',[req.session.user_id]);render(req,res,'notifications','Notifications',{rows})});
app.get('/feedback.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const selectedReservationId=Number.parseInt(String(req.query.reservation_id||''),10)||0;
  if(selectedReservationId){
    const [selected]=await pool.execute(
      "SELECT id FROM reservations r WHERE r.id=? AND r.user_id=? AND r.status='completed' AND NOT EXISTS (SELECT 1 FROM feedback f WHERE f.user_id=r.user_id AND f.reservation_id=r.id)",
      [selectedReservationId,req.session.user_id]
    );
    if(!selected[0]){
      flash(req,'error','Feedback for this reservation has already been submitted or the reservation is not eligible.');
      return res.redirect('/reservations.php');
    }
  }
  const [reservations]=await pool.execute(
    "SELECT r.id,r.reservation_no FROM reservations r WHERE r.user_id=? AND r.status='completed' AND NOT EXISTS (SELECT 1 FROM feedback f WHERE f.user_id=r.user_id AND f.reservation_id=r.id) ORDER BY r.id DESC",
    [req.session.user_id]
  );
  render(req,res,'feedback','Feedback',{reservations,selectedReservationId,hasEligibleReservation:reservations.length>0});
});
app.post('/feedback.php',async(req,res)=>{
  if(!req.session.user_id)return res.redirect('/login.php');
  const reservationId=Number.parseInt(String(req.body.reservation_id||''),10)||0;
  if(!reservationId){
    flash(req,'error','Feedback is available after you complete a room or laboratory reservation.');
    return res.redirect('/reservations.php');
  }
  const ratingFields=['cleanliness_rating','comfort_environment_rating','reservation_process_rating','rating'];
  const ratings=Object.fromEntries(ratingFields.map(field=>[field,Number(req.body[field])]));
  if(ratingFields.some(field=>!Number.isInteger(ratings[field])||ratings[field]<1||ratings[field]>5)){
    flash(req,'error','Rate each question from 1 to 5 stars before submitting.');
    return res.redirect('/feedback.php'+(reservationId?'?reservation_id='+reservationId:''));
  }
  const connection=await pool.getConnection();
  let transactionStarted=false;
  try{
    await connection.beginTransaction();
    transactionStarted=true;
    const [users]=await connection.execute('SELECT id FROM users WHERE id=? FOR UPDATE',[req.session.user_id]);
    if(!users[0]){
      await connection.rollback();
      transactionStarted=false;
      return res.redirect('/login.php');
    }
    const [existing]=await connection.execute(
      'SELECT id FROM feedback WHERE user_id=? AND reservation_id=? LIMIT 1',
      [req.session.user_id,reservationId]
    );
    if(existing[0]){
      await connection.rollback();
      transactionStarted=false;
      flash(req,'error','You have already submitted feedback for this reservation.');
      return res.redirect('/reservations.php');
    }
    const [reservations]=await connection.execute("SELECT id FROM reservations WHERE id=? AND user_id=? AND status='completed' FOR UPDATE",[reservationId,req.session.user_id]);
    if(!reservations[0]){
      await connection.rollback();
      transactionStarted=false;
      flash(req,'error','Feedback is available after you complete a room or laboratory reservation.');
      return res.redirect('/reservations.php');
    }
    await connection.execute(
      'INSERT INTO feedback(user_id,reservation_id,cleanliness_rating,comfort_environment_rating,reservation_process_rating,rating,comment) VALUES(?,?,?,?,?,?,?)',
      [req.session.user_id,reservationId,ratings.cleanliness_rating,ratings.comfort_environment_rating,ratings.reservation_process_rating,ratings.rating,req.body.comment||'']
    );
    await connection.commit();
    transactionStarted=false;
  }catch(error){
    if(transactionStarted)await connection.rollback();
    throw error;
  }finally{
    connection.release();
  }
  flash(req,'success','Feedback submitted.');
  res.redirect('/reservations.php');
});
app.get('/admin/index.php', role(['admin', 'staff']), async (req, res) => {
  const [[usersCount]] = await pool.query("SELECT COUNT(*) n FROM users WHERE role NOT IN ('admin','staff')");
  const [[buildingsCount]] = await pool.query("SELECT COUNT(*) n FROM buildings WHERE status='active'");
  const [[roomsCount]] = await pool.query("SELECT COUNT(*) n FROM rooms");
  const [[labsCount]] = await pool.query("SELECT COUNT(*) n FROM rooms WHERE room_type LIKE '%Laboratory%'");
  const [[pendingCount]] = await pool.query("SELECT COUNT(*) n FROM reservations WHERE status='pending'");
  const [[approvedCount]] = await pool.query("SELECT COUNT(*) n FROM reservations WHERE status='approved'");
  const [[activeBookingsCount]] = await pool.query("SELECT COUNT(*) n FROM reservations WHERE status IN ('pending','approved') AND reservation_date >= CURDATE()");
  const [[todayCount]] = await pool.query("SELECT COUNT(*) n FROM reservations WHERE reservation_date=CURDATE()");
  const [[maintenanceCount]] = await pool.query("SELECT COUNT(*) n FROM rooms WHERE status='maintenance'");
  const [recentReservations] = await pool.query("SELECT r.*, u.name user_name, rm.name room_name, b.name building_name FROM reservations r JOIN users u ON u.id=r.user_id JOIN rooms rm ON rm.id=r.room_id JOIN buildings b ON b.id=rm.building_id ORDER BY r.id DESC LIMIT 5");
  const [recentUsers] = await pool.query("SELECT * FROM users ORDER BY id DESC LIMIT 5");
  const [pendingRequests] = await pool.query("SELECT r.*, u.name user_name, rm.name room_name, b.name building_name FROM reservations r JOIN users u ON u.id=r.user_id JOIN rooms rm ON rm.id=r.room_id JOIN buildings b ON b.id=rm.building_id WHERE r.status='pending' ORDER BY r.id DESC LIMIT 5");
  const [recentNotifications] = await pool.query("SELECT n.*, u.name user_name FROM notifications n JOIN users u ON u.id=n.user_id ORDER BY n.id DESC LIMIT 5");

  const now = new Date();
  const currentMonth = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}`;
  const monthValue = /^\d{4}-\d{2}$/.test(req.query.month||'') ? req.query.month : currentMonth;
  const [year, month] = monthValue.split('-').map(Number);
  const monthDate = new Date(year, month-1, 1);
  const monthStart = `${monthValue}-01`;
  const nextMonthDate = new Date(year, month, 1);
  const monthEnd = `${nextMonthDate.getFullYear()}-${String(nextMonthDate.getMonth()+1).padStart(2,'0')}-01`;
  const [calendarReservations] = await pool.execute(`SELECT r.reservation_no,DATE_FORMAT(r.reservation_date,'%Y-%m-%d') reservation_day,
      TIME_FORMAT(r.start_time,'%h:%i %p') start_label,TIME_FORMAT(r.end_time,'%h:%i %p') end_label,
      r.status,u.name user_name,rm.name room_name,rm.room_number,b.name building_name
      FROM reservations r JOIN users u ON u.id=r.user_id JOIN rooms rm ON rm.id=r.room_id JOIN buildings b ON b.id=rm.building_id
      WHERE r.reservation_date>=? AND r.reservation_date<? AND r.status IN ('pending','approved') ORDER BY r.reservation_date,r.start_time`, [monthStart, monthEnd]);
  const reservationCountsByDay = {};
  calendarReservations.forEach(item => { reservationCountsByDay[item.reservation_day]=(reservationCountsByDay[item.reservation_day]||0)+1; });
  const daysInMonth = new Date(year, month, 0).getDate();
  const requestedDay = Number(req.query.day);
  const selectedDay = requestedDay >= 1 && requestedDay <= daysInMonth ? requestedDay : (monthValue===currentMonth ? now.getDate() : 1);
  const firstWeekday = (monthDate.getDay()+6)%7;
  const calendarCells = Array.from({length: firstWeekday+daysInMonth}, (_,index) => {
    if(index<firstWeekday) return null;
    const day=index-firstWeekday+1;
    const key=`${monthValue}-${String(day).padStart(2,'0')}`;
    return {day,key,count:reservationCountsByDay[key]||0,selected:day===selectedDay,today:monthValue===currentMonth&&day===now.getDate()};
  });
  const selectedDateKey = `${monthValue}-${String(selectedDay).padStart(2,'0')}`;
  const selectedDayReservations = calendarReservations.filter(item=>item.reservation_day===selectedDateKey);
  const previousMonthDate = new Date(year, month-2, 1);
  const nextCalendarMonthDate = new Date(year, month, 1);
  const monthLabel = monthDate.toLocaleDateString('en-US',{month:'long',year:'numeric'});
  const [roomMixRows] = await pool.query(`SELECT
      SUM(CASE WHEN room_type LIKE '%Laboratory%' THEN 1 ELSE 0 END) labs,
      SUM(CASE WHEN room_type IN ('Room','Classroom') THEN 1 ELSE 0 END) rooms,
      SUM(CASE WHEN room_type IS NULL OR (room_type NOT LIKE '%Laboratory%' AND room_type NOT IN ('Room','Classroom')) THEN 1 ELSE 0 END) other
      FROM rooms`);
  const roomMix = roomMixRows[0]||{labs:0,rooms:0,other:0};
  const roomMixTotal = Number(roomMix.labs||0)+Number(roomMix.rooms||0)+Number(roomMix.other||0);
  const roomMixPercent = roomMixTotal ? {
    labs:Math.round(Number(roomMix.labs||0)*100/roomMixTotal),
    rooms:Math.round(Number(roomMix.rooms||0)*100/roomMixTotal),
    other:Math.round(Number(roomMix.other||0)*100/roomMixTotal)
  } : {labs:0,rooms:0,other:0};
  const [[bookedRoomsCount]] = await pool.execute("SELECT COUNT(DISTINCT room_id) n FROM reservations WHERE status IN ('pending','approved') AND reservation_date>=? AND reservation_date<?",[monthStart,monthEnd]);
  const [monthlyReservationRows] = await pool.query(`SELECT DATE_FORMAT(reservation_date,'%Y-%m') month_key,COUNT(*) total FROM reservations
      WHERE reservation_date>=DATE_SUB(DATE_FORMAT(CURDATE(),'%Y-%m-01'),INTERVAL 5 MONTH)
      AND reservation_date<DATE_ADD(DATE_FORMAT(CURDATE(),'%Y-%m-01'),INTERVAL 1 MONTH)
      AND status NOT IN ('cancelled','rejected') GROUP BY month_key ORDER BY month_key`);
  const monthlyTotals = Object.fromEntries(monthlyReservationRows.map(item=>[item.month_key,Number(item.total)]));
  const monthlyStats = Array.from({length:6},(_,index)=>{
    const date = new Date(now.getFullYear(),now.getMonth()-5+index,1);
    const key = `${date.getFullYear()}-${String(date.getMonth()+1).padStart(2,'0')}`;
    return {key,label:date.toLocaleDateString('en-US',{month:'short'}),total:monthlyTotals[key]||0};
  });
  const chartMax = Math.max(1,...monthlyStats.map(item=>item.total));
  const chartPoints = monthlyStats.map((item,index)=>`${12+index*55},${130-(item.total/chartMax)*96}`).join(' ');

  render(req, res, 'admin/index', 'Admin Dashboard', {
    stats: {
      users: usersCount.n,
      laboratories: labsCount.n,
      total_buildings: buildingsCount.n,
      total_rooms: roomsCount.n,
      pending_reservations: pendingCount.n,
      approved_reservations: approvedCount.n,
      active_bookings: activeBookingsCount.n,
      utilization: roomsCount.n ? Math.round(bookedRoomsCount.n*100/roomsCount.n) : 0,
      today_reservations: todayCount.n,
      rooms_under_maintenance: maintenanceCount.n,
      room_mix:roomMixPercent
    },
    monthLabel,
    monthValue,
    previousMonth:`${previousMonthDate.getFullYear()}-${String(previousMonthDate.getMonth()+1).padStart(2,'0')}`,
    nextMonth:`${nextCalendarMonthDate.getFullYear()}-${String(nextCalendarMonthDate.getMonth()+1).padStart(2,'0')}`,
    calendarCells,
    selectedDay,
    selectedDayReservations,
    monthlyStats,
    chartPoints,
    recentReservations,
    recentUsers,
    pendingRequests,
    recentNotifications
  });
});
app.get('/admin/notifications.php', role(['admin', 'staff']), async (req, res) => {
  const [rows] = await pool.query("SELECT n.*, u.name user_name FROM notifications n JOIN users u ON u.id=n.user_id ORDER BY n.id DESC");
  const [users] = await pool.query("SELECT id,name,email FROM users WHERE status='active' AND role NOT IN ('admin') ORDER BY name");
  render(req, res, 'admin/notifications', 'Notifications', { rows, users });
});
app.post('/admin/notifications.php', role(['admin', 'staff']), async (req, res) => {
  const title = (req.body.title || '').trim();
  const message = (req.body.message || '').trim();
  const recipient = req.body.recipient || 'all';
  const notificationType = req.body.notification_type || 'System';
  const allowedNotificationTypes=['Reservation','Maintenance','System','Reminder','Announcement'];
  if (!title || !message) {
    flash(req, 'error', 'Title and message are required.');
    return res.redirect('/admin/notifications.php');
  }
  if(!allowedNotificationTypes.includes(notificationType)){
    flash(req,'error','Choose a valid notification type.');
    return res.redirect('/admin/notifications.php');
  }
  if(recipient === 'all') {
    const [users] = await pool.query("SELECT id FROM users WHERE status='active'");
    for (const user of users) {
      await pool.execute('INSERT INTO notifications(user_id,title,message,notification_type,priority,is_read) VALUES(?,?,?,?,?,0)', [user.id, title, message, notificationType, req.body.priority||'normal']);
    }
    flash(req, 'success', 'Notification sent to all active users.');
  } else {
    await pool.execute('INSERT INTO notifications(user_id,title,message,notification_type,priority,is_read) VALUES(?,?,?,?,?,0)', [+recipient, title, message, notificationType, req.body.priority||'normal']);
    flash(req, 'success', 'Notification sent.');
  }
  res.redirect('/admin/notifications.php');
});
app.get('/admin/feedback.php', role(['admin', 'staff']), async (req, res) => {
  const tab = ['feedback','issues'].includes(req.query.tab) ? req.query.tab : 'feedback';
  const search = (req.query.search || '').trim();
  const ratingFilter = req.query.rating || '';
  const issuePriority = req.query.priority || '';
  const issueStatus = req.query.status || '';

  const feedbackParams = [];
  let feedbackSql = `SELECT f.id, f.rating, f.cleanliness_rating, f.comfort_environment_rating, f.reservation_process_rating, f.comment, f.created_at,
      u.name user_name, r.reservation_no, rm.name room_name, b.name building_name
      FROM feedback f
      JOIN users u ON u.id=f.user_id
      LEFT JOIN reservations r ON r.id=f.reservation_id
      LEFT JOIN rooms rm ON rm.id=r.room_id
      LEFT JOIN buildings b ON b.id=rm.building_id
      WHERE 1=1`;
  if(search){
    feedbackSql += ' AND (u.name LIKE ? OR rm.name LIKE ? OR b.name LIKE ? OR f.comment LIKE ?)';
    const pattern = `%${search}%`;
    feedbackParams.push(pattern, pattern, pattern, pattern);
  }
  if(ratingFilter){
    feedbackSql += ' AND f.rating=?';
    feedbackParams.push(Number(ratingFilter));
  }
  feedbackSql += ' ORDER BY f.id DESC';
  const [feedbackRows] = await pool.execute(feedbackSql, feedbackParams);

  const issueParams = [];
  let issueSql = `SELECT ir.*, u.name user_name, r.name room_name, res.reservation_no
      FROM issue_reports ir
      JOIN users u ON u.id=ir.user_id
      LEFT JOIN rooms r ON r.id=ir.room_id
      LEFT JOIN reservations res ON res.id=ir.reservation_id
      WHERE 1=1`;
  if(search){
    issueSql += ' AND (u.name LIKE ? OR r.name LIKE ? OR ir.title LIKE ? OR ir.description LIKE ?)';
    const pattern = `%${search}%`;
    issueParams.push(pattern, pattern, pattern, pattern);
  }
  if(issuePriority){ issueSql += ' AND ir.priority=?'; issueParams.push(issuePriority); }
  if(issueStatus){ issueSql += ' AND ir.status=?'; issueParams.push(issueStatus); }
  issueSql += ' ORDER BY ir.id DESC';
  const [issueRows] = await pool.execute(issueSql, issueParams);

  const [[feedbackTotal]] = await pool.query('SELECT COUNT(*) n FROM feedback');
  const [[issueTotal]] = await pool.query('SELECT COUNT(*) n FROM issue_reports');
  const [[pendingIssues]] = await pool.query("SELECT COUNT(*) n FROM issue_reports WHERE status IN ('open','in_progress')");
  const [[resolvedIssues]] = await pool.query("SELECT COUNT(*) n FROM issue_reports WHERE status IN ('resolved','closed')");
  const [[ratingSummary]] = await pool.query('SELECT COALESCE(ROUND(AVG(rating),1),0) avg_rating, SUM(CASE WHEN rating=5 THEN 1 ELSE 0 END) star5, SUM(CASE WHEN rating=4 THEN 1 ELSE 0 END) star4, SUM(CASE WHEN rating=3 THEN 1 ELSE 0 END) star3, SUM(CASE WHEN rating=2 THEN 1 ELSE 0 END) star2, SUM(CASE WHEN rating=1 THEN 1 ELSE 0 END) star1 FROM feedback');

  render(req, res, 'admin/feedback', 'Feedback & Issues', {
    tab,
    search,
    ratingFilter,
    issuePriority,
    issueStatus,
    feedbackRows,
    issueRows,
    summary: {
      totalFeedback: Number(feedbackTotal.n || 0),
      totalIssues: Number(issueTotal.n || 0),
      pendingIssues: Number(pendingIssues.n || 0),
      resolvedIssues: Number(resolvedIssues.n || 0)
    },
    ratingSummary: {
      avg_rating: Number(ratingSummary.avg_rating || 0),
      star5: Number(ratingSummary.star5 || 0),
      star4: Number(ratingSummary.star4 || 0),
      star3: Number(ratingSummary.star3 || 0),
      star2: Number(ratingSummary.star2 || 0),
      star1: Number(ratingSummary.star1 || 0)
    }
  });
});
app.get('/admin/issue-report.php', role(['admin', 'staff']), async (req, res) => {
  const issueId = Number.parseInt(String(req.query.id || ''), 10) || 0;
  const [rows] = await pool.execute(
    `SELECT ir.*,u.name user_name,u.email user_email,u.contact_number user_contact,
      r.name room_name,r.room_number,b.name building_name,
      res.reservation_no,res.reservation_date,res.start_time,res.end_time
     FROM issue_reports ir
     JOIN users u ON u.id=ir.user_id
     LEFT JOIN rooms r ON r.id=ir.room_id
     LEFT JOIN buildings b ON b.id=r.building_id
     LEFT JOIN reservations res ON res.id=ir.reservation_id
     WHERE ir.id=?`,
    [issueId]
  );
  if (!rows[0]) return res.status(404).send('Issue report not found.');
  render(req, res, 'admin/issue-report', `Issue ISS-${rows[0].id}`, { issue: rows[0] });
});
app.post('/admin/feedback.php', role(['admin', 'staff']), async (req, res) => {
  const action = req.body.action || 'issue_status';
  const id = +req.body.id || 0;
  if (action === 'delete_feedback' && id) {
    await pool.execute('DELETE FROM feedback WHERE id=?', [id]);
    flash(req, 'success', 'Feedback deleted.');
  } else if (action === 'delete_issue' && id) {
    await pool.execute('DELETE FROM issue_reports WHERE id=?', [id]);
    flash(req, 'success', 'Issue deleted.');
  } else {
    const status = req.body.status || 'open';
    if (id) {
      await pool.execute('UPDATE issue_reports SET status=? WHERE id=?', [status, id]);
      flash(req, 'success', 'Issue status updated.');
    } else {
      flash(req, 'error', 'Issue not found.');
    }
  }
  res.redirect('/admin/feedback.php?tab=' + (req.body.tab || 'issues'));
});
app.get('/admin/settings.php', role(['admin']), async (req, res) => {
  const [admins] = await pool.query("SELECT id,name,email,role FROM users WHERE role='admin' ORDER BY id DESC LIMIT 5");
  const [settingRows] = await pool.query('SELECT setting_key,setting_value FROM system_settings');
  const settings=Object.fromEntries(settingRows.map(row=>[row.setting_key,row.setting_value]));
  render(req, res, 'admin/settings', 'System Settings', { admins, settings });
});
app.post('/admin/settings.php', role(['admin']), async (req, res) => {
  const settings={
    system_name:typeof req.body.system_name==='string'?req.body.system_name.trim():'',
    contact_info:typeof req.body.contact_info==='string'?req.body.contact_info.trim():'',
    operating_hours:typeof req.body.operating_hours==='string'?req.body.operating_hours.trim():'',
    reservation_rules:typeof req.body.reservation_rules==='string'?req.body.reservation_rules.trim():''
  };
  if(!settings.system_name||settings.system_name.length>100||
     !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(settings.contact_info)||settings.contact_info.length>150||
     !settings.operating_hours||settings.operating_hours.length>100||
     !settings.reservation_rules||settings.reservation_rules.length>255){
    flash(req,'error','Enter a valid system name, contact email, operating hours, and reservation rules.');
    return res.redirect('/admin/settings.php');
  }
  await pool.execute(
    `INSERT INTO system_settings (setting_key,setting_value) VALUES
      ('system_name',?),('contact_info',?),('operating_hours',?),('reservation_rules',?)
     ON DUPLICATE KEY UPDATE setting_value=VALUES(setting_value)`,
    [settings.system_name,settings.contact_info,settings.operating_hours,settings.reservation_rules]
  );
  flash(req, 'success', 'System settings saved.');
  res.redirect('/admin/settings.php');
});
app.get('/admin/reservations.php', role(['admin', 'staff']), async (req, res) => {
  await completeElapsedReservations();
  const search=(req.query.search||'').trim();
  const [statusRows]=await pool.query('SELECT status,COUNT(*) total FROM reservations GROUP BY status');
  const statusCounts={pending:0,approved:0,rejected:0,cancelled:0,completed:0};
  statusRows.forEach(row=>{statusCounts[row.status]=Number(row.total)});
  let sql='SELECT r.*,(TIMESTAMP(r.reservation_date,r.end_time)<=NOW()) can_complete,u.name user_name,rm.name room_name,b.name building_name FROM reservations r JOIN users u ON u.id=r.user_id JOIN rooms rm ON rm.id=r.room_id JOIN buildings b ON b.id=rm.building_id';
  const values=[];
  if(search){
    sql+=' WHERE r.reservation_no LIKE ? OR u.name LIKE ? OR rm.name LIKE ? OR b.name LIKE ? OR r.status LIKE ?';
    const pattern=`%${search}%`;
    values.push(pattern,pattern,pattern,pattern,pattern);
  }
  const [rows] = await pool.execute(sql+' ORDER BY r.id DESC',values);
  render(req, res, 'admin/reservations', 'Manage Reservations', { rows, search, statusCounts });
});
app.post('/admin/reservations.php', role(['admin', 'staff']), async (req, res) => {
  const id = +req.body.id;
  const action = req.body.action;
  const [reservationRows]=await pool.execute("SELECT user_id,reservation_no,status,room_id,DATE_FORMAT(reservation_date,'%Y-%m-%d') reservation_date FROM reservations WHERE id=?",[id]);
  const reservation=reservationRows[0];
  if(!reservation)return res.status(404).send('Reservation not found.');
  if (action === 'approve') {
    await pool.execute("UPDATE reservations SET status='approved' WHERE id=?", [id]);
    await notifyUser(reservation.user_id,'Reservation approved',`Your reservation ${reservation.reservation_no} was approved.`, 'Reservation');
  } else if (action === 'reject') {
    await pool.execute("UPDATE reservations SET status='rejected',rejection_reason=? WHERE id=?", [req.body.reason || 'Rejected by staff.', id]);
    await notifyUser(reservation.user_id,'Reservation update',`Your reservation ${reservation.reservation_no} was not approved. ${req.body.reason||''}`.trim(), 'Reservation');
    if(['pending','approved'].includes(reservation.status))await notifyAvailableWaitlistSlots(reservation.room_id,reservation.reservation_date);
  } else if (action === 'cancel') {
    await pool.execute("UPDATE reservations SET status='cancelled' WHERE id=?", [id]);
    await notifyUser(reservation.user_id,'Reservation cancelled',`Your reservation ${reservation.reservation_no} was cancelled.`, 'Reservation');
    if(['pending','approved'].includes(reservation.status))await notifyAvailableWaitlistSlots(reservation.room_id,reservation.reservation_date);
  } else if (action === 'complete') {
    const [result]=await pool.execute("UPDATE reservations SET status='completed' WHERE id=? AND status='approved' AND TIMESTAMP(reservation_date,end_time)<=NOW()", [id]);
    if(!result.affectedRows){
      flash(req,'error','Only approved reservations that have ended can be marked completed.');
      return res.redirect('/admin/reservations.php');
    }
    flash(req,'success','Reservation marked completed.');
    return res.redirect('/admin/reservations.php');
  }
  flash(req, 'success', 'Reservation updated.');
  res.redirect('/admin/reservations.php');
});
// Communications overview
app.get('/admin/communications.php', role(['admin','staff']), async(req,res)=>{
  const [[notifCount]] = await pool.query('SELECT COUNT(*) n FROM notifications');
  const [[unreadCount]] = await pool.query('SELECT COUNT(*) n FROM notifications WHERE is_read=0');
  const [recentNotif] = await pool.query('SELECT n.*,u.name user_name FROM notifications n JOIN users u ON u.id=n.user_id ORDER BY n.id DESC LIMIT 5');
  render(req,res,'admin/communications','Communications',{notifCount:notifCount.n,unreadCount:unreadCount.n,recentNotif});
});
app.get('/admin/announcements.php', role(['admin', 'staff']), async (req, res) => {
  flash(req, 'info', 'Announcements have been removed from the admin area.');
  return res.redirect('/admin/index.php');
});
app.post('/admin/announcements.php', role(['admin', 'staff']), async (req, res) => {
  flash(req, 'info', 'Announcements have been removed from the admin area.');
  return res.redirect('/admin/index.php');
});
app.get('/admin/reports.php', role(['admin', 'staff']), async (req, res) => {
  const tabs=['reservations','maintenance','rooms','users','buildings'];
  const requestedTab=String(req.query.tab||'reservations');
  const tab=tabs.includes(requestedTab)?requestedTab:'reservations';
  const dateFrom=String(req.query.from||'');
  const dateTo=String(req.query.to||'');
  const filterBuilding=Number.parseInt(String(req.query.building||''),10)||0;
  const filterRoom=Number.parseInt(String(req.query.room||''),10)||0;
  const filterStatus=String(req.query.status||'');
  const filterType=String(req.query.type||'');
  const filterPriority=String(req.query.priority||'');
  const filterRole=String(req.query.role||'');
  const filterDepartment=String(req.query.department||'');
  const data={};
  const [buildings]=await pool.query('SELECT id,name,code FROM buildings ORDER BY name');
  const [allRooms]=await pool.query('SELECT id,name,room_number,room_type,building_id FROM rooms ORDER BY room_number');

  if(tab==='reservations'){
    let sql=`SELECT r.reservation_no,r.reservation_date,r.start_time,r.end_time,r.status,
        u.name user_name,rm.name room_name,rm.room_number,b.name building_name,b.code building_code
        FROM reservations r JOIN users u ON u.id=r.user_id JOIN rooms rm ON rm.id=r.room_id
        JOIN buildings b ON b.id=rm.building_id WHERE 1=1`;
    const values=[];
    if(dateFrom){sql+=' AND r.reservation_date>=?';values.push(dateFrom)}
    if(dateTo){sql+=' AND r.reservation_date<=?';values.push(dateTo)}
    if(filterBuilding){sql+=' AND b.id=?';values.push(filterBuilding)}
    if(filterRoom){sql+=' AND rm.id=?';values.push(filterRoom)}
    if(filterStatus){sql+=' AND r.status=?';values.push(filterStatus)}
    const [rows]=await pool.execute(sql+' ORDER BY r.reservation_date DESC,r.start_time DESC',values);
    data.reservationRows=rows;
    data.reservationSummary={total:rows.length,pending:0,approved:0,rejected:0,cancelled:0,completed:0};
    rows.forEach(row=>{if(data.reservationSummary[row.status]!==undefined)data.reservationSummary[row.status]++});
  }

  if(tab==='maintenance'){
    let sql=`SELECT * FROM (
      SELECT CONCAT('MR-',m.id) request_no,CONCAT(r.name,' ',r.room_number) item,
        m.reason issue,m.priority,m.status,r.name item_name,
        COALESCE(m.start_datetime,m.created_at) report_date
        FROM maintenance m JOIN rooms r ON r.id=m.room_id
      UNION ALL
      SELECT CONCAT('IR-',ir.id),COALESCE(CONCAT(r.name,' ',r.room_number),'Room unavailable'),
        ir.title,ir.priority,
        CASE ir.status WHEN 'open' THEN 'pending' WHEN 'in_progress' THEN 'ongoing' WHEN 'resolved' THEN 'completed' ELSE 'cancelled' END,
        r.name,ir.created_at
        FROM issue_reports ir LEFT JOIN rooms r ON r.id=ir.room_id
    ) maintenance_records WHERE 1=1`;
    const values=[];
    if(dateFrom){sql+=' AND DATE(report_date)>=?';values.push(dateFrom)}
    if(dateTo){sql+=' AND DATE(report_date)<=?';values.push(dateTo)}
    if(filterStatus){sql+=' AND status=?';values.push(filterStatus)}
    if(filterPriority){sql+=' AND priority=?';values.push(filterPriority)}
    const [rows]=await pool.execute(sql+' ORDER BY report_date DESC',values);
    data.maintenanceRows=rows;
    data.maintenanceSummary={total:rows.length,pending:0,scheduled:0,ongoing:0,completed:0,cancelled:0};
    rows.forEach(row=>{if(data.maintenanceSummary[row.status]!==undefined)data.maintenanceSummary[row.status]++});
  }

  if(tab==='rooms'){
    let sql=`SELECT rm.name room_name,rm.room_number,b.name building_name,rm.room_type,rm.capacity,
        rm.status FROM rooms rm JOIN buildings b ON b.id=rm.building_id WHERE 1=1`;
    const values=[];
    if(filterBuilding){sql+=' AND b.id=?';values.push(filterBuilding)}
    if(filterType){sql+=' AND rm.room_type=?';values.push(filterType)}
    if(filterStatus){sql+=' AND rm.status=?';values.push(filterStatus)}
    const [rows]=await pool.execute(sql+' ORDER BY b.name,rm.room_number',values);
    data.roomRows=rows;
  }

  if(tab==='users'){
    let sql='SELECT name,email,role,department,status,created_at FROM users WHERE 1=1';
    const values=[];
    if(filterRole){sql+=' AND role=?';values.push(filterRole)}
    if(filterDepartment){sql+=' AND department=?';values.push(filterDepartment)}
    if(filterStatus){sql+=' AND status=?';values.push(filterStatus)}
    const [rows]=await pool.execute(sql+' ORDER BY name',values);
    const [departments]=await pool.query("SELECT DISTINCT department FROM users WHERE department IS NOT NULL AND department<>'' ORDER BY department");
    data.userRows=rows;
    data.departments=departments.map(row=>row.department);
  }

  if(tab==='buildings'){
    const [rows]=await pool.query(`SELECT b.name building_name,b.code,COUNT(r.id) room_count,
        COALESCE(SUM(r.status='available'),0) available_count,
        COALESCE(SUM(r.status='maintenance'),0) maintenance_count,b.status
        FROM buildings b LEFT JOIN rooms r ON r.building_id=b.id GROUP BY b.id ORDER BY b.name`);
    data.buildingRows=rows;
  }

  render(req,res,'admin/reports','Reports',{
    tab,dateFrom,dateTo,filterBuilding,filterRoom,filterStatus,filterType,filterPriority,filterRole,filterDepartment,
    buildings,allRooms,generatedAt:new Date(),...data
  });
});
app.get('/admin/maintenance.php', role(['admin', 'staff']), async (req, res) => {
  await updateMaintenanceStatuses();
  const [rooms] = await pool.query('SELECT r.id,r.name,r.room_number,r.building_id,r.room_type,b.name building_name FROM rooms r JOIN buildings b ON b.id=r.building_id ORDER BY b.name,r.room_number,r.id');
  const [rows] = await pool.query('SELECT m.*,TIMESTAMPDIFF(MINUTE,m.start_datetime,m.end_datetime) duration_minutes,r.name room_name,r.room_type,b.name building_name FROM maintenance m JOIN rooms r ON r.id=m.room_id JOIN buildings b ON b.id=r.building_id ORDER BY m.id DESC');
  const [issueReports] = await pool.query('SELECT ir.*,u.name user_name,r.name room_name,r.room_type,b.name building_name,res.reservation_no FROM issue_reports ir JOIN users u ON u.id=ir.user_id LEFT JOIN rooms r ON r.id=ir.room_id LEFT JOIN buildings b ON b.id=r.building_id LEFT JOIN reservations res ON res.id=ir.reservation_id ORDER BY ir.id DESC');
  const search=(req.query.search||'').toLowerCase();
  const status=req.query.status||'';
  const priority=req.query.priority||'';
  const normalizeStatus=value=>({open:'pending',in_progress:'ongoing',resolved:'completed',closed:'completed',scheduled:'scheduled',ongoing:'ongoing',completed:'completed',cancelled:'cancelled'}[value]||value);
  const records=[
    ...rows.map(item=>({id:'room-'+item.id,item_id:item.id,room_id:item.room_id,item:item.room_name,issue:item.reason,description:item.description,priority:(item.priority||'normal').toLowerCase(),status:normalizeStatus(item.status),date:item.start_datetime,end_date:item.end_datetime,duration_minutes:item.duration_minutes,created_date:item.created_at,source:'scheduled',room_name:item.room_name,room_type:item.room_type,building_name:item.building_name,assigned_to:item.assigned_to||'Facility Staff'})),
    ...issueReports.map(item=>({id:'issue-'+item.id,item_id:item.id,item:item.room_name||'Room unavailable',issue:item.title,description:item.description,priority:item.priority||'normal',status:normalizeStatus(item.status),issue_status:item.status,date:item.created_at,source:'report',user_name:item.user_name,room_name:item.room_name,room_type:item.room_type,building_name:item.building_name,reservation_no:item.reservation_no}))
  ].filter(item=>{const hay=[item.item,item.issue,item.description,item.user_name,item.room_name,item.reservation_no].join(' ').toLowerCase();return(!search||hay.includes(search))&&(!status||item.status===status)&&(!priority||item.priority===priority)});
  const counts={under:await pool.query("SELECT COUNT(*) n FROM maintenance WHERE status IN ('scheduled','ongoing') AND start_datetime<=CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00') AND end_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00')"),scheduled:await pool.query("SELECT COUNT(*) n FROM maintenance WHERE status='scheduled' AND start_datetime>CONVERT_TZ(UTC_TIMESTAMP(),'+00:00','+08:00')"),completed:await pool.query("SELECT (SELECT COUNT(*) FROM maintenance WHERE status='completed')+(SELECT COUNT(*) FROM issue_reports WHERE status IN ('resolved','closed')) n")};
  const now=new Date();
  const recent=records.filter(item=>(item.source==='scheduled' && item.date && new Date(item.date)<=now && item.status!=='scheduled') || item.source==='report').slice(0,3);
  render(req, res, 'admin/maintenance', 'Maintenance', { rooms, rows, issueReports, records, recent, counts:{under:counts.under[0][0].n,scheduled:counts.scheduled[0][0].n,completed:counts.completed[0][0].n},search,status,priority });
});
app.post('/admin/maintenance.php', role(['admin', 'staff']), async (req, res) => {
  if(req.body.action==='update_issue'){
    const allowedIssueStatuses=['open','in_progress','resolved','closed'];
    if(!allowedIssueStatuses.includes(req.body.status)){
      flash(req,'error','Choose a valid issue status.');
      return res.redirect('/admin/maintenance.php');
    }
    await pool.execute('UPDATE issue_reports SET status=? WHERE id=?',[req.body.status,+req.body.id]);
    flash(req,'success','Maintenance request updated.');
    return res.redirect('/admin/maintenance.php');
  }
  const room = Number(req.body.room_id);
  const startDateTime=String(req.body.start_datetime||'').trim();
  const endDateTime=String(req.body.end_datetime||'').trim();
  const dateTimePattern=/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
  const isValidLocalDateTime=value=>{
    const match=dateTimePattern.exec(value);
    if(!match)return false;
    const [year,month,day,hour,minute]=value.match(/\d+/g).map(Number);
    if(year<1000||month<1||month>12||day<1||hour>23||minute>59)return false;
    const check=new Date(Date.UTC(year,month-1,day));
    return check.getUTCFullYear()===year&&check.getUTCMonth()===month-1&&check.getUTCDate()===day;
  };
  if(!isValidLocalDateTime(startDateTime)||!isValidLocalDateTime(endDateTime)||startDateTime>=endDateTime){
    flash(req,'error','Enter a valid maintenance start and expected completion time. The completion must be later than the start.');
    return res.redirect('/admin/maintenance.php');
  }
  const requestedType=String(req.body.resource_type||'').toLowerCase();
  const [selectedRoom] = await pool.execute('SELECT id,room_type FROM rooms WHERE id=?',[room]);
  const isLaboratory=selectedRoom[0]&&/lab/i.test(selectedRoom[0].room_type||'');
  if(!Number.isInteger(room) || room < 1 || !selectedRoom[0] || !['room','laboratory'].includes(requestedType) || (requestedType==='laboratory')!==Boolean(isLaboratory)){
    flash(req,'error','Select a valid room or laboratory for maintenance.');
    return res.redirect('/admin/maintenance.php');
  }
  const priority = ['low','normal','high','urgent'].includes((req.body.priority||'normal').toLowerCase()) ? (req.body.priority||'normal').toLowerCase() : 'normal';
  const conn=await pool.getConnection();
  try{
    await conn.beginTransaction();
    const [lockedRooms]=await conn.execute('SELECT id FROM rooms WHERE id=? FOR UPDATE',[room]);
    if(!lockedRooms[0]){
      const error=new Error('The selected room is no longer available.');
      error.code='MAINTENANCE_CONFLICT';
      throw error;
    }
    const [reservationConflicts]=await conn.execute(`SELECT COUNT(*) n FROM reservations
      WHERE room_id=? AND status IN ('pending','approved')
        AND CONCAT(reservation_date,' ',start_time)<? AND CONCAT(reservation_date,' ',end_time)>?`,
      [room,endDateTime.replace('T',' '),startDateTime.replace('T',' ')]);
    if(Number(reservationConflicts[0].n)>0){
      const error=new Error('This maintenance interval overlaps a pending or approved reservation. Resolve the reservation before scheduling maintenance.');
      error.code='MAINTENANCE_CONFLICT';
      throw error;
    }
    const [maintenanceConflicts]=await conn.execute(`SELECT COUNT(*) n FROM maintenance
      WHERE room_id=? AND status IN ('scheduled','ongoing')
        AND start_datetime<? AND end_datetime>?`,
      [room,endDateTime.replace('T',' '),startDateTime.replace('T',' ')]);
    if(Number(maintenanceConflicts[0].n)>0){
      const error=new Error('This maintenance interval overlaps another scheduled maintenance period.');
      error.code='MAINTENANCE_CONFLICT';
      throw error;
    }
    await conn.execute("INSERT INTO maintenance(room_id,assigned_to,reason,description,start_datetime,end_datetime,priority) VALUES(?,'Facility Staff',?,?,?,?,?)", [room, req.body.reason, req.body.description, startDateTime.replace('T',' '), endDateTime.replace('T',' '), priority]);
    await conn.commit();
  }catch(error){
    await conn.rollback();
    if(error.code==='MAINTENANCE_CONFLICT'){
      flash(req,'error',error.message);
      return res.redirect('/admin/maintenance.php');
    }
    throw error;
  }finally{conn.release()}
  flash(req, 'success', 'Maintenance interval scheduled.');
  res.redirect('/admin/maintenance.php');
});
app.get('/admin/users.php', role(['admin']), async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM users ORDER BY id DESC');
  render(req, res, 'admin/users', 'Users', { rows });
});
app.post('/admin/users.php', role(['admin']), async (req, res) => {
  await pool.execute('UPDATE users SET role=?,status=? WHERE id=?', [req.body.role, req.body.status, +req.body.id]);
  flash(req, 'success', 'User updated.');
  res.redirect('/admin/users.php');
});
app.get('/admin/building-view.php', role(['admin','staff']), async(req,res)=>{
  const bid = +req.query.id||0;
  const [b] = await pool.execute('SELECT * FROM buildings WHERE id=?',[bid]);
  if(!b[0]) return res.send('Building not found.');
  let [rooms] = await pool.execute('SELECT * FROM rooms WHERE building_id=? ORDER BY room_number',[bid]);
  rooms=filterRoomsByMaxFloor(rooms,maxFloorForBuilding(b[0].code));
  render(req,res,'admin/building-view',b[0].name+' — Rooms',{building:b[0],rooms,floorSections:buildFloorSections(rooms,{maxFloor:maxFloorForBuilding(b[0].code)})});
});
app.get('/admin/buildings.php', role(['admin', 'staff']), async (req, res) => {
  let edit = null;
  if (req.query.edit) {
    const [x] = await pool.execute('SELECT * FROM buildings WHERE id=?', [+req.query.edit]);
    edit = x[0];
  }
  try { await pool.query("ALTER TABLE buildings ADD COLUMN image VARCHAR(255) NULL"); } catch(e){}
  const [rows] = await pool.query("SELECT b.*,COUNT(DISTINCT CASE WHEN b.code='CTHBM' THEN CASE WHEN LOWER(TRIM(r.floor)) REGEXP '(^|[^0-9])(1|2)(st|nd)?([^0-9]|$)' OR LOWER(r.floor) LIKE '%ground%' THEN r.id END ELSE r.id END) room_count FROM buildings b LEFT JOIN rooms r ON r.building_id=b.id GROUP BY b.id ORDER BY b.id");
  render(req, res, 'admin/buildings', 'Manage Buildings', { edit, rows });
});
app.post('/admin/buildings.php', role(['admin', 'staff']), receiveFacilityImage, async (req, res, next) => {
  const id = Number.parseInt(req.body.id, 10) || 0;
  const action = req.body.action || 'save';

  try {
    if (action === 'delete' && id) {
      await pool.execute('DELETE FROM rooms WHERE building_id=?', [id]);
      await pool.execute('DELETE FROM buildings WHERE id=?', [id]);
      flash(req, 'success', 'Building deleted.');
      return res.redirect('/admin/buildings.php');
    }

    const name = String(req.body.name || '').trim();
    const code = String(req.body.code || '').trim();
    const location = String(req.body.location || '').trim();
    const description = String(req.body.description || '').trim();
    const status = String(req.body.status || 'active');
    const editUrl = id ? `/admin/buildings.php?edit=${id}` : '/admin/buildings.php';
    if (!name || name.length > 150) {
      flash(req, 'error', 'Building name is required and must be 150 characters or fewer.');
      return res.redirect(editUrl);
    }
    if (!code || code.length > 30) {
      flash(req, 'error', 'Building code is required and must be 30 characters or fewer.');
      return res.redirect(editUrl);
    }
    if (location.length > 255) {
      flash(req, 'error', 'Location must be 255 characters or fewer.');
      return res.redirect(editUrl);
    }
    if (!['active', 'inactive'].includes(status)) {
      flash(req, 'error', 'Select a valid building status.');
      return res.redirect(editUrl);
    }

    const imagePath = req.file ? '/assets/uploads/' + req.file.filename : null;
    let oldImage = null;
    let savedRoomId = id;
    if (id) {
      if (imagePath) {
        const [old] = await pool.execute('SELECT image FROM buildings WHERE id=?', [id]);
        oldImage = old[0]?.image || null;
        await pool.execute('UPDATE buildings SET name=?,code=?,description=?,location=?,status=?,image=? WHERE id=?', [name, code, description || null, location || null, status, imagePath, id]);
      } else {
        await pool.execute('UPDATE buildings SET name=?,code=?,description=?,location=?,status=? WHERE id=?', [name, code, description || null, location || null, status, id]);
      }
    } else {
      await pool.execute('INSERT INTO buildings(name,code,description,location,image) VALUES(?,?,?,?,?)', [name, code, description || null, location || null, imagePath]);
    }
    if (oldImage) {
      try { fs.unlinkSync(path.join(__dirname, 'public', oldImage)); }
      catch (error) { console.error('Could not remove replaced building image:', error); }
    }
    flash(req, 'success', 'Building saved.');
    return res.redirect('/admin/buildings.php');
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') {
      flash(req, 'error', 'That building code is already in use. Enter a unique code and try again.');
      return res.redirect(id ? `/admin/buildings.php?edit=${id}` : '/admin/buildings.php');
    }
    return next(error);
  }
});
app.get('/admin/rooms.php', role(['admin', 'staff']), async (req, res, next) => {
  try {
    const [buildings] = await pool.query('SELECT * FROM buildings ORDER BY name');
    let edit = null;
    if (req.query.edit) {
      const [x] = await pool.execute('SELECT * FROM rooms WHERE id=?', [+req.query.edit]);
      edit = x[0];
    }
    const fromBuilding = req.query.from_building || (edit ? edit.building_id : null);
    const initialRoomType = req.query.new_type === 'Laboratory' ? 'Laboratory' : 'Room';
    const initialFloor = normalizeRoomFloor(req.query.floor);
    const showRoomForm = Boolean(req.query.new_type || req.query.from_building);
    const [rows] = await pool.query('SELECT r.*,b.name building_name FROM rooms r JOIN buildings b ON b.id=r.building_id ORDER BY b.id,r.room_number,r.id');
    render(req, res, 'admin/rooms', 'Manage Rooms', { buildings, edit, rows, fromBuilding, initialRoomType, initialFloor, showRoomForm });
  } catch(e) { next(e); }
});
app.post('/admin/rooms.php', role(['admin', 'staff']), receiveFacilityImage, async (req, res) => {
  const id = +req.body.id;
  const action = req.body.action || 'save';
  let savedRoomId = id || 0;

  if (action === 'delete' && id) {
    await pool.execute('DELETE FROM rooms WHERE id=?', [id]);
    flash(req, 'success', 'Room deleted.');
    if (Number(req.body.from_building) > 0) {
      return res.redirect('/admin/building-view.php?id=' + Number(req.body.from_building));
    }
    return res.redirect('/admin/rooms.php');
  }

  const submittedFloor=String(req.body.floor||'').trim();
  const floor=submittedFloor==='not-set'?null:normalizeRoomFloor(submittedFloor);
  if (submittedFloor!=='not-set'&&!floor) {
    if (req.file) { try { fs.unlinkSync(req.file.path); } catch(e) { console.error('Could not remove room image after floor validation failed:', e.message); } }
    flash(req, 'error', 'Choose a valid floor from 1st Floor to 4th Floor.');
    if (req.body.from_building) {
      const query = new URLSearchParams({ from_building: req.body.from_building });
      if (id) query.set('edit', String(id));
      else query.set('new_type', /laboratory/i.test(req.body.room_type || '') ? 'Laboratory' : 'Room');
      return res.redirect('/admin/rooms.php?' + query.toString());
    }
    if (id) return res.redirect('/admin/rooms.php?edit=' + encodeURIComponent(id));
    return res.redirect('/admin/rooms.php?new_type=' + (/laboratory/i.test(req.body.room_type || '') ? 'Laboratory' : 'Room'));
  }
  if(floor){
    const [targetBuilding]=await pool.execute('SELECT code FROM buildings WHERE id=?',[+req.body.building_id||0]);
    if(targetBuilding[0]?.code==='CTHBM'&&Number(floor.match(/\d+/)?.[0])>2){
      if(req.file){try{fs.unlinkSync(req.file.path)}catch(error){console.error('Could not remove room image after floor validation failed:',error.message)}}
      flash(req,'error','The College of Tourism, Hospitality & Business Management only has 1st and 2nd floors.');
      const query=new URLSearchParams({from_building:String(req.body.building_id||'')});
      if(id)query.set('edit',String(id));
      else query.set('new_type',/laboratory/i.test(req.body.room_type||'')?'Laboratory':'Room');
      return res.redirect('/admin/rooms.php?'+query.toString());
    }
  }

  const imagePath = req.file ? '/assets/uploads/' + req.file.filename : null;
  const allowedRoomTypes=['Room','Laboratory','Computer Laboratory'];
  const roomType=String(req.body.room_type||'');
  if(!allowedRoomTypes.includes(roomType)){
    if(req.file){try{fs.unlinkSync(req.file.path)}catch(error){console.error('Could not remove invalid room image:',error.message)}}
    flash(req,'error','Choose Room, Laboratory, or Computer Laboratory as the type.');
    const target=new URLSearchParams();
    if(req.body.from_building)target.set('from_building',req.body.from_building);
    if(id)target.set('edit',String(id));
    else target.set('new_type',/laboratory/i.test(roomType)?'Laboratory':'Room');
    return res.redirect('/admin/rooms.php'+(target.size?'?'+target.toString():''));
  }
  const d = [+req.body.building_id, req.body.name, req.body.room_number, floor, roomType, +req.body.capacity, req.body.description, req.body.status, req.body.operating_start, req.body.operating_end];
  const [duplicateRoomNumbers] = await pool.execute('SELECT id FROM rooms WHERE building_id=? AND room_number=? AND id<>? LIMIT 1', [d[0], d[2], id]);
  if (duplicateRoomNumbers[0]) {
    if (req.file) { try { fs.unlinkSync(req.file.path); } catch(e){} }
    flash(req, 'error', 'That room number is already used in this building. Choose a different room number before saving the photo.');
    if (Number(req.body.from_building) > 0) {
      const query = new URLSearchParams({ from_building: req.body.from_building, new_type: /laboratory/i.test(req.body.room_type || '') ? 'Laboratory' : 'Room' });
      return res.redirect('/admin/rooms.php?' + query.toString());
    }
    return res.redirect(id ? '/admin/rooms.php?edit=' + id : '/admin/rooms.php?new_type=' + (/laboratory/i.test(req.body.room_type || '') ? 'Laboratory' : 'Room'));
  }

  let oldImage = null;
  if (id) {
    if (imagePath) {
      const [old] = await pool.execute('SELECT image FROM rooms WHERE id=?', [id]);
      oldImage = old[0]?.image || null;
      await pool.execute('UPDATE rooms SET building_id=?,name=?,room_number=?,floor=?,room_type=?,capacity=?,description=?,status=?,operating_start=?,operating_end=?,image=? WHERE id=?', [...d, imagePath, id]);
    } else {
      await pool.execute('UPDATE rooms SET building_id=?,name=?,room_number=?,floor=?,room_type=?,capacity=?,description=?,status=?,operating_start=?,operating_end=? WHERE id=?', [...d, id]);
    }
  } else {
    const [result] = await pool.execute('INSERT INTO rooms(building_id,name,room_number,floor,room_type,capacity,description,status,operating_start,operating_end,image) VALUES(?,?,?,?,?,?,?,?,?,?,?)', [...d, imagePath]);
    savedRoomId = result.insertId;
  }
  if (oldImage) { try { fs.unlinkSync(path.join(__dirname, 'public', oldImage)); } catch(e){} }
  flash(req, 'success', 'Room saved.');
  res.redirect('/admin/building-view.php?id=' + encodeURIComponent(d[0]) + '&saved_room=' + encodeURIComponent(savedRoomId));
});
// ── Spacezy assistant (chatbot): POST /api/chatbot ──────────────────────────
require('./chatbot')(app,{
  getPool:()=>pool,
  makeNo,
  audit,
  notifyUser,
  currentUser
});

app.use((err,req,res,next)=>{
  if(err instanceof multer.MulterError || err.message==='Unsupported image format'){
    console.error('Image upload rejected:',err.message);
    const message=err.code==='LIMIT_FILE_SIZE'?'Image must be 10 MB or smaller.':'Choose a JPG, PNG, GIF, or WebP image.';
    if(req.session){
      req.session.flash={...(req.session.flash||{}),error:message};
      let target='/admin/rooms.php';
      if(req.path==='/admin/buildings.php'){
        target=req.body?.id?`/admin/buildings.php?edit=${encodeURIComponent(req.body.id)}`:'/admin/buildings.php';
      }else{
        const query=new URLSearchParams();
        if(req.body?.from_building) query.set('from_building',req.body.from_building);
        if(/laboratory/i.test(req.body?.room_type||'')) query.set('new_type','Laboratory');
        if(query.size) target+='?'+query.toString();
      }
      return req.session.save(()=>res.redirect(target));
    }
    return res.status(400).send(message);
  }
  console.error(err);
  res.status(500).send('Server error. Check your Node.js/MySQL configuration.');
});

initializeDatabase()
  .then((dbPool) => {
    pool = dbPool;
    return ensureSessionStoreSchema(pool)
      .then(() => ensureBootstrapAdmin())
      .then(() => ensureSystemSettingsSchema())
      .then(() => ensureIssueReportSchema())
      .then(() => ensureMaintenanceSchema())
      .then(() => removeLegacyRoomRateColumn())
      .then(() => ensureReservationPeopleCountNullable())
      .then(() => ensureCommunicationsSchema())
      .then(() => ensureFeedbackRatingSchema());
  })
  .then(() => ensureBuildingFloorLayout())
  .then(async () => {
    await completeElapsedReservations();
    await updateMaintenanceStatuses();
    const reservationCompletionTimer=setInterval(()=>{
      completeElapsedReservations().catch(error=>console.error('Reservation auto-completion failed:',error));
    },60*1000);
    reservationCompletionTimer.unref();
    const maintenanceStatusTimer=setInterval(()=>{
      updateMaintenanceStatuses().catch(error=>console.error('Maintenance status update failed:',error));
    },60*1000);
    maintenanceStatusTimer.unref();
    return app.listen(PORT, '0.0.0.0', () => {
      console.log(`CampuSlot server listening on 0.0.0.0:${PORT}`);
    });
  })
  .catch(err => {
    console.error('Database initialization failed:', err);
    process.exit(1);
  });
