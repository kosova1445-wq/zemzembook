<?php
declare(strict_types=1);
// ZemZem: scoped one-time-ticket relay. No SMTP or Supabase admin secrets on host.
header('Content-Type: application/json; charset=utf-8');
header('Cache-Control: no-store, private');
header('X-Content-Type-Options: nosniff');
function zz_reply(int $status, array $data): void {
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
const ZZ_AUTH = 'https://ysvtrhizgcioyycwlkrk.supabase.co/functions/v1/customer-auth-mail';
const ZZ_PROJECT = 'ysvtrhizgcioyycwlkrk.supabase.co';
const ZZ_PUBLIC = 'sb_publishable_HosI5ns0isB0FyQHrGbXwA_9LKzaFMD';
const ZZ_FROM = 'info@zemzem.al';
$method = $_SERVER['REQUEST_METHOD'] ?? '';
if ($method === 'GET') {
    $ready = function_exists('mail') && function_exists('curl_init');
    zz_reply($ready ? 200 : 503, ['ready'=>$ready]);
}
if ($method !== 'POST') zz_reply(405, ['ok'=>false]);
$ticket = $_SERVER['HTTP_X_ZEMZEM_MAIL_TICKET'] ?? '';
if (!is_string($ticket) || !preg_match('/^[a-f0-9]{64}$/D', $ticket)) zz_reply(403, ['ok'=>false]);
if ((int)($_SERVER['CONTENT_LENGTH'] ?? 0) > 8192) zz_reply(413, ['ok'=>false]);
$raw = file_get_contents('php://input', false, null, 0, 8193);
if (!is_string($raw) || strlen($raw) > 8192) zz_reply(400, ['ok'=>false]);
$data = json_decode($raw, true, 8);
if (!is_array($data) || ($data['kind'] ?? '') !== 'signup') zz_reply(400, ['ok'=>false]);
$email = $data['email'] ?? '';
$link = $data['link'] ?? '';
if (!is_string($email) || strlen($email)>254 || !filter_var($email, FILTER_VALIDATE_EMAIL)
    || preg_match('/[\r\n]/', $email) || !is_string($link) || strlen($link)>4096
    || preg_match('/[\r\n]/', $link)) zz_reply(400, ['ok'=>false]);
$p = parse_url($link);
if (!is_array($p) || ($p['scheme']??'') !== 'https' || ($p['host']??'') !== ZZ_PROJECT
    || ($p['path']??'') !== '/auth/v1/verify' || isset($p['user']) || isset($p['pass']) || isset($p['port']))
    zz_reply(400,['ok'=>false]);
parse_str($p['query']??'', $query);
if (($query['type']??'') !== 'signup' || !is_string($query['token']??null)
    || ($query['redirect_to']??'') !== 'https://www.zemzem.al/account.html') zz_reply(400,['ok'=>false]);
if (!function_exists('curl_init') || !function_exists('mail')) zz_reply(503,['ok'=>false]);
// Claim the exact payload once. A public API key is not a credential; the 256-bit
// one-time ticket is the authorization, cannot be minted through this relay.
$claim = json_encode(['kind'=>'claim','ticket'=>$ticket,'digest'=>hash('sha256',$raw)]);
$ch = curl_init(ZZ_AUTH);
curl_setopt_array($ch, [
    CURLOPT_POST=>true, CURLOPT_POSTFIELDS=>$claim, CURLOPT_RETURNTRANSFER=>true,
    CURLOPT_HTTPHEADER=>['Content-Type: application/json','apikey: '.ZZ_PUBLIC],
    CURLOPT_CONNECTTIMEOUT=>6, CURLOPT_TIMEOUT=>12, CURLOPT_FOLLOWLOCATION=>false,
    CURLOPT_SSL_VERIFYPEER=>true, CURLOPT_SSL_VERIFYHOST=>2
]);
$answer = curl_exec($ch);
$status = (int)curl_getinfo($ch,CURLINFO_HTTP_CODE);
curl_close($ch);
$verified = is_string($answer) ? json_decode($answer,true) : null;
if ($status !== 200 || !is_array($verified) || ($verified['ok']??false) !== true) zz_reply(403,['ok'=>false]);
$subject = '=?UTF-8?B?'.base64_encode('Konfirmo llogarinë tënde në ZemZem').'?=';
$safeLink = htmlspecialchars($link, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
$body = '<!doctype html><html lang="sq"><body style="font-family:Arial,sans-serif;color:#24313b;max-width:580px;margin:24px auto;padding:24px"><h2>ZemZem.al</h2><p>Për të aktivizuar llogarinë tënde, kliko butonin më poshtë.</p><p><a style="display:inline-block;padding:13px 20px;background:#006e75;color:white;border-radius:8px;text-decoration:none" href="'.$safeLink.'">Verifiko emailin</a></p><p>Nëse nuk e ke bërë këtë kërkesë, mund ta shpërfillësh emailin.</p><p>Me respekt,<br>ZemZem</p></body></html>';
$headers = "From: ZemZem <".ZZ_FROM.">\r\nMIME-Version: 1.0\r\nContent-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: 8bit\r\n";
$sent = @mail($email, $subject, $body, $headers, '-f'.ZZ_FROM);
zz_reply($sent?200:503,['ok'=>$sent]);
