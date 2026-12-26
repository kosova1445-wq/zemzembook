<?php
// Temporary, test-only, high-entropy authenticated probe. No book/customer data or routing changes.
declare(strict_types=1);
const PILOT_HASH = 'f9c9ec4609bcf86e93112f562c919fb7d90327f2e3fbaf5f454725feb433e0a3';
const PILOT_EXPIRY = 1798329719;
const PDF_BYTES = 67109382;
const PDF_SHA = '78bab72e7de80e97cab97e11eea2c83233dc8a6b44854787bd0be8670acbc7b3';
header('Cache-Control: private, no-store, max-age=0');
header('X-Content-Type-Options: nosniff');
header('Referrer-Policy: no-referrer');
function reply(int $status, array $data): void {
    http_response_code($status);
    header('Content-Type: application/json; charset=UTF-8');
    echo json_encode($data, JSON_UNESCAPED_SLASHES);
    exit;
}
$token = $_SERVER['HTTP_X_ZZ_PILOT'] ?? '';
if (time() > PILOT_EXPIRY || !is_string($token) || !preg_match('/\A[a-f0-9]{64}\z/D', $token) || !hash_equals(PILOT_HASH, hash('sha256',$token))) {
    reply(404, ['error'=>'NOT_FOUND']);
}
$doc=realpath((string)($_SERVER['DOCUMENT_ROOT'] ?? ''));
if ($doc===false || !preg_match('~\A(/home[0-9]*/[^/]+)(?:/|$)~D',$doc,$m)) reply(503,['error'=>'HOME_UNVERIFIED']);
$home=realpath($m[1]);
if ($home===false || $doc===$home) reply(503,['error'=>'PRIVATE_ROOT_UNVERIFIED']);
$root=$home.'/zemzem_private_ebooks';
if (is_link($root) || (!is_dir($root) && !@mkdir($root,0700))) reply(503,['error'=>'PRIVATE_DIRECTORY_UNAVAILABLE']);
if ((fileperms($root)&0077)!==0) reply(503,['error'=>'PRIVATE_DIRECTORY_PERMISSIONS']);
$real=realpath($root);
if ($real!==$root || strpos($real.'/', $doc.'/')===0 || !is_writable($real)) reply(503,['error'=>'PRIVATE_DIRECTORY_UNVERIFIED']);
$path=$real.'/pilot-'.substr(PILOT_HASH,0,16).'.pdf';
$temp=$path.'.part';
$lockPath=$path.'.lock';
if (is_link($path)||is_link($temp)||is_link($lockPath)) reply(503,['error'=>'PRIVATE_FILE_UNVERIFIED']);
$lock=@fopen($lockPath,'c');
if (!$lock || !flock($lock,LOCK_EX|LOCK_NB)) reply(409,['error'=>'PILOT_BUSY']);
@chmod($lockPath,0600);
$action=(string)($_GET['action'] ?? '');
$method=(string)($_SERVER['REQUEST_METHOD'] ?? '');
if ($action==='health' && $method==='GET') {
    reply(200,['ok'=>true,'private_root_verified'=>true,'php_version'=>PHP_VERSION,'file_uploads'=>ini_get('file_uploads'),'upload_max_filesize'=>ini_get('upload_max_filesize'),'post_max_size'=>ini_get('post_max_size'),'memory_limit'=>ini_get('memory_limit'),'max_execution_time'=>ini_get('max_execution_time'),'partition_free_mib'=>floor((float)@disk_free_space($real)/1048576),'target_bytes'=>PDF_BYTES]);
}
if ($action==='upload' && $method==='PUT') {
    if (isset($_SERVER['CONTENT_LENGTH']) && (int)$_SERVER['CONTENT_LENGTH']!==PDF_BYTES) reply(400,['error'=>'WRONG_LENGTH']);
    if (file_exists($path)) reply(409,['error'=>'ALREADY_UPLOADED']);
    if ((float)@disk_free_space($real)<PDF_BYTES*2) reply(507,['error'=>'LOW_DISK_SPACE']);
    $in=@fopen('php://input','rb');$out=@fopen($temp,'xb');
    if (!$in || !$out) { if(is_resource($in))fclose($in);if(is_resource($out))fclose($out);reply(500,['error'=>'OPEN_FAILED']); }
    @chmod($temp,0600);
    $ctx=hash_init('sha256');$length=0;$ok=true;
    while (!feof($in)) {
        $chunk=fread($in,1048576);
        if ($chunk===false || ($chunk===''&&!feof($in))) {$ok=false;break;}
        $length+=strlen($chunk);
        if ($length>PDF_BYTES || fwrite($out,$chunk)!==strlen($chunk)) {$ok=false;break;}
        hash_update($ctx,$chunk);
    }
    fclose($in);fclose($out);
    if (!$ok || $length!==PDF_BYTES || !hash_equals(PDF_SHA,hash_final($ctx)) || !@rename($temp,$path)) {
        @unlink($temp);reply(400,['error'=>'INTEGRITY_FAILED','received_bytes'=>$length]);
    }
    reply(201,['ok'=>true,'stored_bytes'=>$length,'sha256'=>PDF_SHA,'private_root_verified'=>true]);
}
if ($action==='download' && ($method==='GET'||$method==='HEAD')) {
    if (!is_file($path) || filesize($path)!==PDF_BYTES) reply(404,['error'=>'NOT_FOUND']);
    $start=0;$end=PDF_BYTES-1;$range=$_SERVER['HTTP_RANGE'] ?? '';
    if ($range!=='') {
        if (!preg_match('/\Abytes=(\d{1,12})-(\d{0,12})\z/D',$range,$p)) {
            header('Content-Range: bytes */'.PDF_BYTES);reply(416,['error'=>'UNSUPPORTED_RANGE']);
        }
        $start=(int)$p[1];$end=$p[2]===''?PDF_BYTES-1:min(PDF_BYTES-1,(int)$p[2]);
        if ($start>$end || $start>=PDF_BYTES) {header('Content-Range: bytes */'.PDF_BYTES);reply(416,['error'=>'INVALID_RANGE']);}
        http_response_code(206);header('Content-Range: bytes '.$start.'-'.$end.'/'.PDF_BYTES);
    }
    header('Accept-Ranges: bytes');header('Content-Type: application/pdf');header('Content-Disposition: inline; filename="zemzem-pilot.pdf"');
    header('Content-Length: '.($end-$start+1));
    if ($method==='HEAD') exit;
    $file=fopen($path,'rb');fseek($file,$start);
    $left=$end-$start+1;
    while ($left>0&&!feof($file)) {$chunk=fread($file,min(1048576,$left));if($chunk===false||$chunk==='')break;echo $chunk;$left-=strlen($chunk);}
    fclose($file);exit;
}
if ($action==='cleanup' && $method==='POST') {
    if(is_file($path)) @unlink($path);
    if(is_file($temp)) @unlink($temp);
    reply(200,['ok'=>true,'clean'=>!file_exists($path)&&!file_exists($temp)]);
}
reply(404,['error'=>'NOT_FOUND']);
