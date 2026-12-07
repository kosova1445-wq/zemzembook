<?php
// Serve the existing storefront with server-rendered public metadata for all visitors.
header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: no-cache, must-revalidate');
$template = file_get_contents(__DIR__ . '/ebook.html');
if ($template === false) { http_response_code(500); exit; }
$id = $_GET['id'] ?? '';
if (!is_string($id) || !preg_match('/\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/i', $id)) { echo $template; exit; }
$base = 'https://www.zemzem.al';
$canonical = $base . '/ebook.html?id=' . rawurlencode(strtolower($id));
$api = 'https://ysvtrhizgcioyycwlkrk.supabase.co/rest/v1/storefront_ebooks?select=id,title,author_name,short_description,description,cover_url,social_image_url&id=eq.' . rawurlencode($id) . '&limit=1';
$key = 'sb_publishable_HosI5ns0isB0FyQHrGbXwA_9LKzaFMD';
$headers = ['apikey: ' . $key, 'Accept: application/json'];
$raw = false;
if (function_exists('curl_init')) {
    $ch = curl_init($api);
    curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => true, CURLOPT_CONNECTTIMEOUT => 2, CURLOPT_TIMEOUT => 5, CURLOPT_HTTPHEADER => $headers]);
    $raw = curl_exec($ch);
    if (curl_getinfo($ch, CURLINFO_HTTP_CODE) !== 200) $raw = false;
    curl_close($ch);
} else {
    $context = stream_context_create(['http' => ['timeout' => 5, 'header' => implode("\r\n", $headers)]]);
    $raw = @file_get_contents($api, false, $context);
}
$rows = is_string($raw) ? json_decode($raw, true) : null;
$book = is_array($rows) ? ($rows[0] ?? null) : null;
if (!is_array($book) || empty($book['title'])) { echo $template; exit; }
function zz_esc($value) { return htmlspecialchars((string)$value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function zz_text($value) { return trim(preg_replace('/\s+/u', ' ', strip_tags((string)$value)) ?? ''); }
function zz_image($value) {
    $value = trim((string)$value);
    if (substr($value, 0, 1) === '/' && substr($value, 0, 2) !== '//') $value = 'https://www.zemzem.al' . $value;
    return filter_var($value, FILTER_VALIDATE_URL) && strtolower((string)parse_url($value, PHP_URL_SCHEME)) === 'https' ? $value : '';
}
$title = zz_text($book['title']) . ' – eBook | ZemZem';
$author = zz_text($book['author_name'] ?? '');
$desc = zz_text($book['short_description'] ?? '') ?: zz_text($book['description'] ?? '');
$desc = ($author !== '' ? $author . ' · ' : '') . ($desc ?: 'Lexoje eBook-un në ZemZem.al.');
if (function_exists('mb_strimwidth')) $desc = mb_strimwidth($desc, 0, 200, '…', 'UTF-8');
$image = zz_image($book['social_image_url'] ?? '') ?: zz_image($book['cover_url'] ?? '');
$meta = '<link rel="canonical" href="' . zz_esc($canonical) . '">' . "\n";
foreach (['og:type'=>'book','og:site_name'=>'ZemZem','og:title'=>$title,'og:description'=>$desc,'og:url'=>$canonical,'og:locale'=>'sq_AL','book:author'=>$author,'og:image'=>$image,'og:image:alt'=>zz_text($book['title'])] as $name=>$value) {
    if ($value !== '') $meta .= '<meta property="' . zz_esc($name) . '" content="' . zz_esc($value) . '">' . "\n";
}
foreach (['twitter:card'=>$image ? 'summary_large_image' : 'summary','twitter:title'=>$title,'twitter:description'=>$desc,'twitter:image'=>$image] as $name=>$value) {
    if ($value !== '') $meta .= '<meta name="' . zz_esc($name) . '" content="' . zz_esc($value) . '">' . "\n";
}
$template = preg_replace_callback('~<title>.*?</title>~is', function() use ($title) { return '<title>' . zz_esc($title) . '</title>'; }, $template, 1);
$template = preg_replace_callback('~<meta\s+name="description"\s+content="[^"]*"\s*/?>~i', function() use ($desc) { return '<meta name="description" content="' . zz_esc($desc) . '">'; }, $template, 1);
echo preg_replace_callback('~</head>~i', function() use ($meta) { return $meta . '</head>'; }, $template, 1);
