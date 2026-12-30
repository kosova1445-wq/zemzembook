<?php
declare(strict_types=1);
// ZemZem editorial API. Disabled until a private, verified hosting adapter is installed.
ini_set('display_errors', '0');
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: private, no-store');
header('X-Content-Type-Options: nosniff');
function reply(array $data, int $status=200): void { http_response_code($status); echo json_encode($data, JSON_UNESCAPED_UNICODE|JSON_INVALID_UTF8_SUBSTITUTE); exit; }
final class EditorialError extends RuntimeException { public int $status; function __construct(string $m,int $s=400){parent::__construct($m);$this->status=$s;} }
function reject(string $m,int $s=400): void { throw new EditorialError($m,$s); }
function uid($v): string { if(!is_string($v)||!preg_match('/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/iD',$v)) reject('Identifikues i pavlefshëm.'); return strtolower($v); }
function field($v,int $max,bool $required=false): string { if(!is_string($v)||!preg_match('//u',$v)||strlen($v)>$max*4) reject('Tekst i pavlefshëm.'); $v=trim($v); if(($required&&$v==='')||preg_match_all('/./us',$v)>$max)reject('Kontrollo gjatësinë e tekstit.'); return $v; }
function number($v): int { if(!is_int($v)||$v<1||$v>100000) reject('Faqe e pavlefshme.');return $v; }
function native(string $path,string $token,string $method='GET',?array $body=null,?string $upload=null): array {
    $url='https://www.zemzem.al/native-api-stage'.$path;
    $h=['apikey: zemzem-native-public','Authorization: Bearer '.$token,'Accept: application/json'];
    $ch=curl_init($url);
    $opts=[CURLOPT_CUSTOMREQUEST=>$method,CURLOPT_RETURNTRANSFER=>true,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT=>8,CURLOPT_TIMEOUT=>$upload?180:20,CURLOPT_SSL_VERIFYPEER=>true,CURLOPT_SSL_VERIFYHOST=>2];
    $stream=null;
    if($body!==null){$h[]='Content-Type: application/json';$opts[CURLOPT_POSTFIELDS]=json_encode($body===[]?(object)[]:$body);}
    if($upload!==null){$stream=fopen($upload,'rb');if(!$stream)reject('PDF nuk u hap.',500);$h[]='Content-Type: application/pdf';$opts[CURLOPT_UPLOAD]=true;$opts[CURLOPT_INFILE]=$stream;$opts[CURLOPT_INFILESIZE]=filesize($upload);}
    $opts[CURLOPT_HTTPHEADER]=$h;curl_setopt_array($ch,$opts);$r=curl_exec($ch);$status=(int)curl_getinfo($ch,CURLINFO_HTTP_CODE);curl_close($ch);if($stream)fclose($stream);
    $d=is_string($r)?json_decode($r,true):null;
    if($status<200||$status>=300||!is_array($d)) reject('API-ja native nuk e konfirmoi kërkesën.', $status===401||$status===403?403:502);
    return $d;
}
function sql(PDO $db,string $query,array $params=[]): PDOStatement {$s=$db->prepare($query);$s->execute($params);return $s;}
function report(PDO $db,string $id): array {$row=sql($db,'SELECT * FROM reports WHERE id=?',[$id])->fetch(PDO::FETCH_ASSOC);if(!$row)reject('Raportimi nuk u gjet.',404);return $row;}
function publicRow(array $r): array {unset($r['draft_path'],$r['backup_path']);return $r;}
function activePdf(array $cfg,string $book,string $token): array {
    $rows=native('/rest/v1/ebook_files?ebook_id=eq.'.rawurlencode($book).'&format=eq.pdf&is_active=eq.true&select=*&limit=2',$token);
    if(count($rows)!==1||!isset($rows[0]['id'],$rows[0]['version']))reject('Nuk u gjet një version unik aktiv i PDF-së.',409);
    $r=$rows[0];$key=$cfg['path_column']??'';$rel=$r[$key]??null;
    if(!is_string($rel)||$rel===''||strpos($rel,"\0")!==false)reject('Përshtatësi i skedarëve nuk është verifikuar.',503);
    $root=realpath($cfg['source_root']??'');$prefix=(string)($cfg['path_prefix']??'');
    if($prefix!==''){if(strpos($rel,$prefix)!==0)reject('Rruga e PDF-së nuk përputhet me konfigurimin.',503);$rel=substr($rel,strlen($prefix));}
    $path=$root?realpath($root.'/'.ltrim($rel,'/')):false;$web=realpath(__DIR__);
    if(!$root||$root===$web||strpos($root,$web.'/')===0||!$path||strpos($path,$root.'/')!==0||!is_file($path)||!is_readable($path)||filesize($path)>200*1024*1024) reject('Burimi privat i PDF-së nuk është i verifikuar.',503);
    return ['id'=>(string)$r['id'],'version'=>(int)$r['version'],'path'=>$path,'sha256'=>hash_file('sha256',$path)];
}
function engine(array $cfg,string $action,string $source,int $page,string $png,?string $output=null,?array $data=null): array {
    $python=realpath($cfg['python']??'');$engine=realpath($cfg['engine']??'');
    if(!$python||!$engine||!is_executable($python)||!is_file($engine)||!function_exists('proc_open'))reject('Motori PDF nuk është konfiguruar.',503);
    $cmd=[$python,$engine,$action,$source,(string)$page,$png];if($output)$cmd=array_merge($cmd,['--output',$output]);
    $p=proc_open($cmd,[0=>['pipe','r'],1=>['pipe','w'],2=>['pipe','w']],$pipes,null,null,['bypass_shell'=>true]);
    if(!is_resource($p))reject('Motori PDF nuk u nis.',503);
    fwrite($pipes[0],$data?json_encode($data,JSON_UNESCAPED_UNICODE):'');fclose($pipes[0]);
    $out=stream_get_contents($pipes[1],32768);fclose($pipes[1]);stream_get_contents($pipes[2],32768);fclose($pipes[2]);$exit=proc_close($p);
    $r=json_decode($out?:'',true);if($exit!==0||!is_array($r)||empty($r['sha256']))reject('Redaktimi nuk u krye. Kontrollo zonën, fontin dhe formatin e PDF-së.',422);return $r;
}
function imageData(string $path): string {if(!is_file($path)||filesize($path)>12*1024*1024)reject('Parapamja nuk u krijua.',500);return 'data:image/png;base64,'.base64_encode(file_get_contents($path));}
function copyVerified(string $source,string $dest,string $hash):void {if(!copy($source,$dest)||hash_file('sha256',$dest)!==$hash){@unlink($dest);reject('Kopja rezervë nuk u verifikua.',500);}chmod($dest,0600);}
function publishNative(string $book,string $token,string $path,string $label):array {
    $query=http_build_query(['ebook_id'=>$book,'format'=>'pdf','filename'=>'zemzem-'.$label.'.pdf']);
    $out=native('/functions/v1/ebook-admin-upload?'.$query,$token,'PUT',null,$path);
    if(empty($out['ok'])||empty($out['file']['version']))reject('Publikimi nuk u konfirmua nga hosti.',502);return $out;
}
try{
    if($_SERVER['REQUEST_METHOD']!=='POST')reject('Metodë e palejuar.',405);
    $base=dirname(__DIR__).'/zemzem_editor_private';$config=$base.'/config.php';
    if(!is_file($config))reject('Moduli editorial nuk është aktivizuar.',503);
    $cfg=require $config;
    if(empty($cfg['enabled'])||!extension_loaded('pdo_sqlite')||!extension_loaded('curl'))reject('Moduli editorial nuk është aktivizuar.',503);
    $auth=$_SERVER['HTTP_AUTHORIZATION']??$_SERVER['REDIRECT_HTTP_AUTHORIZATION']??'';
    if(!preg_match('/^Bearer ([A-Za-z0-9._~-]{16,8192})$/D',$auth,$m))reject('Duhet të kyçesh.',401);
    $token=$m[1];$user=native('/auth/v1/user',$token);$userId=uid($user['id']??null);
    if((int)($_SERVER['CONTENT_LENGTH']??0)>24000)reject('Kërkesë shumë e madhe.',413);
    $input=json_decode(file_get_contents('php://input',false,null,0,24001),true);
    if(!is_array($input))reject('Kërkesë e pavlefshme.');
    $op=$input['op']??'';if(!is_string($op))reject('Kërkesë e pavlefshme.');
    $adminOps=['list','create','inspect','stage','reject','publish','rollback'];
    if(in_array($op,$adminOps,true)){
        $access=native('/rest/v1/rpc/admin_access',$token,'POST',[]);
        if(empty($access['authorized']) || (empty($access['full_access']) && !in_array('ebooks',$access['permissions']??[],true)))reject('Nuk ke të drejta administratori.',403);
    }
    if($op==='health')reply(['ok'=>true,'publishing_enabled'=>!empty($cfg['publish_enabled'])&&!empty($cfg['native_version_guard_verified'])]);
    if(!is_dir($base.'/work')&&!mkdir($base.'/work',0700,true))reject('Depoja private nuk u krijua.',500);
    $work=realpath($base.'/work');if(!$work||strpos($work,realpath($base).'/')!==0)reject('Depoja private nuk është e sigurt.',500);
    $db=new PDO('sqlite:'.$base.'/reports.sqlite',null,null,[PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION]);
    $db->exec('PRAGMA busy_timeout=5000');
    $db->exec("CREATE TABLE IF NOT EXISTS reports(id TEXT PRIMARY KEY, user_id TEXT NOT NULL, ebook_id TEXT NOT NULL,title TEXT NOT NULL,page INTEGER NOT NULL,original TEXT NOT NULL,proposed TEXT NOT NULL,category TEXT NOT NULL,note TEXT NOT NULL,state TEXT NOT NULL,created_at TEXT NOT NULL,updated_at TEXT NOT NULL,editor TEXT,source_hash TEXT,source_id TEXT,draft_hash TEXT,draft_path TEXT,backup_path TEXT,published_version INTEGER,decision_note TEXT)");
    if($op==='submit'||$op==='create'){
        $book=uid($input['ebook_id']??null);$page=number($input['page']??null);$original=field($input['original']??'',2000);$proposed=field($input['proposed']??'',2000);$note=field($input['note']??'',1500);
        $category=$input['category']??'';if(!in_array($category,['drejtshkrim','perkthim','arabisht','reference','faqosje','tjeter'],true))reject('Kategoria nuk është e vlefshme.');
        if($original===''&&$proposed===''&&$note==='')reject('Shkruaj gabimin ose arsyetimin.');
        if($op==='submit'){
            $entitlement=uid($input['entitlement_id']??null);$device=field($input['device_id']??'',160,true);
            if(!preg_match('/^[a-zA-Z0-9-]{16,160}$/D',$device))reject('Pajisje e pavlefshme.');
            $session=native('/functions/v1/ebook-reader-session',$token,'POST',['entitlement_id'=>$entitlement,'device_id'=>$device,'device_label'=>'ZemZem Reader']);
            if(($session['ebook']['id']??'')!==$book||empty($session['url']))reject('Nuk ke licencë për këtë libër.',403);
            $title=field($session['ebook']['title']??'eBook',300,true);
        }else{
            $rows=native('/rest/v1/ebooks?id=eq.'.rawurlencode($book).'&select=id,title&limit=1',$token);
            if(count($rows)!==1)reject('Libri nuk u gjet.',404);$title=field($rows[0]['title'],300,true);
        }
        $db->exec('BEGIN IMMEDIATE');
        try {
            $recent=sql($db,"SELECT count(*) FROM reports WHERE user_id=? AND created_at>=datetime('now','-1 hour')",[$userId])->fetchColumn();
            if((int)$recent>=15)reject('Ke arritur kufirin e raportimeve për këtë orë.',429);
            $dup=sql($db,"SELECT id FROM reports WHERE user_id=? AND ebook_id=? AND page=? AND original=? AND proposed=? AND note=? AND created_at>=datetime('now','-10 minutes')",[$userId,$book,$page,$original,$proposed,$note])->fetchColumn();
            if($dup){$db->exec('COMMIT');reply(['ok'=>true,'id'=>$dup,'duplicate'=>true]);}
            $id=bin2hex(random_bytes(16));
            sql($db,"INSERT INTO reports(id,user_id,ebook_id,title,page,original,proposed,category,note,state,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?,'pending',datetime('now'),datetime('now'))",[$id,$userId,$book,$title,$page,$original,$proposed,$category,$note]);$db->exec('COMMIT');
        }catch(Throwable $e){$db->exec('ROLLBACK');throw $e;}
        reply(['ok'=>true,'id'=>$id],201);
    }
    if($op==='mine'){ $rows=sql($db,'SELECT id,title,page,original,proposed,category,state,decision_note,created_at FROM reports WHERE user_id=? ORDER BY created_at DESC LIMIT 100',[$userId])->fetchAll(PDO::FETCH_ASSOC);reply(['ok'=>true,'reports'=>$rows]);}
    if($op==='list'){$rows=sql($db,'SELECT * FROM reports ORDER BY created_at DESC LIMIT 300')->fetchAll(PDO::FETCH_ASSOC);reply(['ok'=>true,'reports'=>array_map('publicRow',$rows),'publishing_enabled'=>!empty($cfg['publish_enabled'])&&!empty($cfg['native_version_guard_verified'])]);}
    if(!in_array($op,['inspect','stage','reject','publish','rollback'],true))reject('Veprim i panjohur.');
    $id=$input['id']??'';if(!is_string($id)||!preg_match('/^[a-f0-9]{32}$/D',$id))reject('Raportim i pavlefshëm.');
    $r=report($db,$id);$book=$r['ebook_id'];
    $lock=fopen($work.'/book-'.$book.'.lock','c');if(!$lock||!flock($lock,LOCK_EX|LOCK_NB))reject('Libri po përpunohet. Provo më vonë.',409);
    $r=report($db,$id);$state=$r['state'];
    if($op==='reject'){
        if(!in_array($state,['pending','draft'],true))reject('Raportimi nuk mund të refuzohet.',409);
        $note=field($input['decision_note']??'',1000,true);
        sql($db,"UPDATE reports SET state='rejected',decision_note=?,editor=?,updated_at=datetime('now') WHERE id=?",[$note,$userId,$id]);reply(['ok'=>true]);
    }
    $a=activePdf($cfg,$book,$token);$page=(int)$r['page'];$nonce=bin2hex(random_bytes(12));$png=$work.'/'.$nonce.'.png';
    if($op==='inspect'){
        if(!in_array($state,['pending','draft'],true))reject('Raportimi është mbyllur.',409);
        try{$meta=engine($cfg,'inspect',$a['path'],$page,$png);$image=imageData($png);}finally{@unlink($png);}reply(['ok'=>true,'meta'=>$meta,'image'=>$image,'version'=>$a['version']]);
    }
    if($op==='stage'){
        if(!in_array($state,['pending','draft'],true)||!hash_equals($a['sha256'],(string)($input['sha256']??'')))reject('Version i ndryshuar; rifresko faqen.',409);
        $rect=$input['rect']??null;if(!is_array($rect)||count($rect)!==4||array_values($rect)!==$rect)reject('Zonë e pavlefshme.');
        $replacement=field($input['replacement']??'',2000);
        $size=$input['font_size']??12;if(!is_int($size)&&!is_float($size))reject('Font i pavlefshëm.');
        $dir=$input['direction']??'auto';if(!in_array($dir,['auto','ltr','rtl'],true))reject('Drejtim i pavlefshëm.');
        $draft=$work.'/'.$nonce.'.pdf';$saved=false;
        try{
            $meta=engine($cfg,'correct',$a['path'],$page,$png,$draft,['sha256'=>$a['sha256'],'rect'=>$rect,'replacement'=>$replacement,'font_size'=>$size,'direction'=>$dir]);
            $image=imageData($png);chmod($draft,0600);
            sql($db,"UPDATE reports SET state='draft',editor=?,source_hash=?,source_id=?,draft_hash=?,draft_path=?,proposed=?,updated_at=datetime('now') WHERE id=?",[$userId,$a['sha256'],$a['id'],$meta['sha256'],$draft,$replacement,$id]);$saved=true;
        }finally{@unlink($png);if(!$saved)@unlink($draft);}reply(['ok'=>true,'image'=>$image,'draft_hash'=>$meta['sha256'],'pages'=>$meta['pages']]);
    }
    if(empty($cfg['publish_enabled'])||empty($cfg['native_version_guard_verified']))reject('Publikimi është i bllokuar deri në verifikimin e versioneve në host.',503);
    if($op==='publish'){
        if($state!=='draft'||$a['id']!==$r['source_id']||!hash_equals($a['sha256'],(string)$r['source_hash'])||!hash_equals((string)$r['draft_hash'],(string)($input['draft_hash']??'')))reject('Parapamja ose versioni ka ndryshuar.',409);
        $draft=$r['draft_path'];if(!$draft||!is_file($draft)||!hash_equals($r['draft_hash'],hash_file('sha256',$draft)))reject('Drafti nuk u verifikua.',409);
        $backup=$work.'/original-'.$id.'-'.$nonce.'.pdf';copyVerified($a['path'],$backup,$a['sha256']);
        sql($db,"UPDATE reports SET state='publishing',backup_path=?,editor=?,updated_at=datetime('now') WHERE id=?",[$backup,$userId,$id]);
        try{
            $out=publishNative($book,$token,$draft,'editor-'.$id);
            $after=activePdf($cfg,$book,$token);
            if($after['version']!==(int)$out['file']['version']||$after['version']<=$a['version']||!hash_equals($r['draft_hash'],$after['sha256']))reject('Versioni i publikuar nuk u verifikua.',502);
            sql($db,"UPDATE reports SET state='published',published_version=?,updated_at=datetime('now') WHERE id=?",[$after['version'],$id]);reply(['ok'=>true,'version'=>$after['version']]);
        }catch(Throwable $e){sql($db,"UPDATE reports SET state='publish_uncertain',updated_at=datetime('now') WHERE id=?",[$id]);reject('Rezultati i publikimit nuk u konfirmua. Mos e përsërit; kontrollo versionet në host.',502);}
    }
    if($op==='rollback'){
        if($state!=='published'||$a['version']!==(int)$r['published_version']||!hash_equals($a['sha256'],(string)$r['draft_hash']))reject('Ka version më të ri; rikthimi nuk lejohet.',409);
        $backup=$r['backup_path'];if(!$backup||!is_file($backup)||!hash_equals($r['source_hash'],hash_file('sha256',$backup)))reject('Kopja rezervë nuk u verifikua.',409);
        sql($db,"UPDATE reports SET state='rolling_back',editor=?,updated_at=datetime('now') WHERE id=?",[$userId,$id]);
        try{$out=publishNative($book,$token,$backup,'rollback-'.$id);$after=activePdf($cfg,$book,$token);if($after['version']!==(int)$out['file']['version']||!hash_equals($r['source_hash'],$after['sha256']))reject('Rikthimi nuk u verifikua.',502);sql($db,"UPDATE reports SET state='rolled_back',updated_at=datetime('now') WHERE id=?",[$id]);reply(['ok'=>true,'version'=>$after['version']]);}catch(Throwable $e){sql($db,"UPDATE reports SET state='rollback_uncertain',updated_at=datetime('now') WHERE id=?",[$id]);reject('Rikthimi nuk u konfirmua; kontrollo versionet.',502);}
    }
    reject('Veprim i panjohur.');
}catch(EditorialError $e){reply(['ok'=>false,'error'=>$e->getMessage()],$e->status);}catch(Throwable $e){reply(['ok'=>false,'error'=>'Gabim i brendshëm editorial.'],500);}
