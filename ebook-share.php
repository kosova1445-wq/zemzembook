<?php
// Serve the existing storefront with server-rendered public metadata for all visitors.
header('Content-Type: text/html; charset=UTF-8');
header('Cache-Control: no-cache, must-revalidate');
$template = file_get_contents(__DIR__ . '/ebook.html');
if ($template === false) { http_response_code(500); exit; }
$id = $_GET['id'] ?? '';
$isImageRequest = isset($_GET['image']) && $_GET['image'] === '1';
if (!is_string($id) || !preg_match('/\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/i', $id)) { if ($isImageRequest) { http_response_code(404); exit; } echo $template; exit; }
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
if (!is_array($book) || empty($book['title'])) { header('Cache-Control: no-store'); if ($isImageRequest) { http_response_code(404); exit; } echo $template; exit; }
function zz_esc($value) { return htmlspecialchars((string)$value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8'); }
function zz_text($value) { return trim(preg_replace('/\s+/u', ' ', strip_tags((string)$value)) ?? ''); }
function zz_image($value) {
    $value = trim((string)$value);
    if (substr($value, 0, 1) === '/' && substr($value, 0, 2) !== '//') $value = 'https://www.zemzem.al' . $value;
    return filter_var($value, FILTER_VALIDATE_URL) && strtolower((string)parse_url($value, PHP_URL_SCHEME)) === 'https' ? $value : '';
}

/** Only public cover objects on the project's fixed storage host may be fetched. */
function zz_public_cover($url) {
    $p = parse_url($url);
    if (!is_array($p) || ($p['scheme'] ?? '') !== 'https' || strtolower($p['host'] ?? '') !== 'ysvtrhizgcioyycwlkrk.supabase.co'
        || isset($p['user']) || isset($p['pass']) || isset($p['port']) || isset($p['fragment'])) return false;
    $path = rawurldecode($p['path'] ?? '');
    if (strpos($path, '/storage/v1/object/public/ebook-covers/') !== 0 || in_array('..', explode('/', $path), true) || strpos($path, chr(92)) !== false || preg_match('/[\x00-\x1f]/', $path)) return false;
    return true;
}
function zz_cover_bytes($url) {
    if (!zz_public_cover($url)) return false;
    $max = 8 * 1024 * 1024;
    if (function_exists('curl_init')) {
        $ch = curl_init($url);
        $bytes = '';
        curl_setopt_array($ch, [CURLOPT_RETURNTRANSFER => false, CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT => 3, CURLOPT_TIMEOUT => 10, CURLOPT_HTTPHEADER => ['Accept: image/*'],
            CURLOPT_WRITEFUNCTION => function($ch, $chunk) use (&$bytes, $max) {
                if (strlen($bytes) + strlen($chunk) > $max) return 0;
                $bytes .= $chunk;
                return strlen($chunk);
            }]);
        $ok = curl_exec($ch);
        $status = (int)curl_getinfo($ch, CURLINFO_HTTP_CODE);
        curl_close($ch);
        return $ok !== false && $status === 200 && $bytes !== '' ? $bytes : false;
    }
    $ctx = stream_context_create(['http'=>['timeout'=>10,'follow_location'=>0,'header'=>'Accept: image/*']]);
    $f = @fopen($url, 'rb', false, $ctx);
    if (!$f) return false;
    $bytes = stream_get_contents($f, $max+1);
    fclose($f);
    return is_string($bytes) && strlen($bytes) <= $max ? $bytes : false;
}
function zz_cover_info($bytes) {
    if (!is_string($bytes) || !function_exists('getimagesizefromstring')) return false;
    $size = @getimagesizefromstring($bytes);
    if (!$size || $size[0] < 1 || $size[1] < 1 || $size[0] * $size[1] > 16000000) return false;
    if (!in_array($size['mime'] ?? '', ['image/jpeg','image/png','image/gif','image/webp'], true)) return false;
    return $size;
}
function zz_can_make_social_card() {
    return function_exists('imagecreatefromstring') && function_exists('imagecreatetruecolor') && function_exists('imagejpeg');
}
/** Keep the whole cover visible; a soft cover-derived backdrop fills the 1200x630 canvas. */
function zz_make_social_card($bytes, $size) {
    if (!zz_can_make_social_card()) return false;
    $src = @imagecreatefromstring($bytes);
    if (!$src) return false;
    $w = (int)$size[0]; $h = (int)$size[1];
    $tw = 1200; $th = 630;
    $canvas = imagecreatetruecolor($tw, $th);
    if (!$canvas) { imagedestroy($src); return false; }
    $bg = imagecolorallocate($canvas, 31, 49, 60);
    imagefill($canvas, 0, 0, $bg);
    // Downsample a center crop to a very small backdrop, blur and enlarge.
    $small = imagecreatetruecolor(120, 63);
    if ($small) {
        $cropW = $w; $cropH = $h;
        if ($w/$h > $tw/$th) $cropW = max(1, (int)round($h*$tw/$th));
        else $cropH = max(1, (int)round($w*$th/$tw));
        imagecopyresampled($small, $src, 0, 0, (int)(($w-$cropW)/2), (int)(($h-$cropH)/2), 120, 63, $cropW, $cropH);
        if (function_exists('imagefilter') && defined('IMG_FILTER_GAUSSIAN_BLUR')) {
            for ($i=0; $i<8; $i++) imagefilter($small, IMG_FILTER_GAUSSIAN_BLUR);
        }
        imagecopyresampled($canvas, $small, 0, 0, 0, 0, $tw, $th, 120, 63);
        imagedestroy($small);
        imagealphablending($canvas, true);
        $shade = imagecolorallocatealpha($canvas, 20, 34, 43, 32);
        imagefilledrectangle($canvas, 0, 0, $tw-1, $th-1, $shade);
    }
    $nearRatio = abs(($w/$h)-($tw/$th)) < 0.12;
    $pad = $nearRatio ? 0 : 24;
    $scale = min(($tw-2*$pad)/$w, ($th-2*$pad)/$h);
    $dw = max(1, (int)round($w*$scale)); $dh = max(1, (int)round($h*$scale));
    $x = (int)(($tw-$dw)/2); $y = (int)(($th-$dh)/2);
    if ($pad) {
        $shadow = imagecolorallocatealpha($canvas, 0, 0, 0, 45);
        imagefilledrectangle($canvas, $x+5, $y+5, $x+$dw+7, $y+$dh+7, $shadow);
    }
    imagecopyresampled($canvas, $src, $x, $y, 0, 0, $dw, $dh, $w, $h);
    ob_start();
    $ok = imagejpeg($canvas, null, 90);
    $out = ob_get_clean();
    imagedestroy($canvas); imagedestroy($src);
    return $ok && is_string($out) && $out !== '' ? $out : false;
}

$title = zz_text($book['title']) . ' – eBook | ZemZem';
$author = zz_text($book['author_name'] ?? '');
$desc = zz_text($book['short_description'] ?? '') ?: zz_text($book['description'] ?? '');
$desc = ($author !== '' ? $author . ' · ' : '') . ($desc ?: 'Lexoje eBook-un në ZemZem.al.');
if (function_exists('mb_strimwidth')) $desc = mb_strimwidth($desc, 0, 200, '…', 'UTF-8');
$originalImage = zz_image($book['social_image_url'] ?? '') ?: zz_image($book['cover_url'] ?? '');
$coverImage = zz_image($book['cover_url'] ?? '');
$trustedImage = zz_public_cover($originalImage);
$normalize = $trustedImage && zz_can_make_social_card();
$version = substr(hash('sha256', 'social-card-v2|' . $originalImage . '|' . $coverImage . '|' . ($normalize ? 'gd' : 'origin')), 0, 20);
$image = $trustedImage ? $base . '/ebook-share.php?image=1&id=' . rawurlencode(strtolower($id)) . '&v=' . $version : $originalImage;
if ($isImageRequest) {
    if (!$trustedImage) { header('Cache-Control: no-store'); http_response_code(404); exit; }
    $bytes = zz_cover_bytes($originalImage);
    $size = zz_cover_info($bytes);
    if (!$size && $coverImage !== $originalImage && zz_public_cover($coverImage)) {
        $bytes = zz_cover_bytes($coverImage);
        $size = zz_cover_info($bytes);
    }
    if (!$size) { header('Cache-Control: no-store'); http_response_code(502); exit; }
    $card = $normalize ? zz_make_social_card($bytes, $size) : false;
    // No incorrect width/height promise: if GD is available but fails, return an error, and the direct image is a secondary OG image.
    if ($normalize && $card === false) { header('Cache-Control: no-store'); http_response_code(502); exit; }
    $data = $card !== false ? $card : $bytes;
    header('Content-Type: ' . ($card !== false ? 'image/jpeg' : $size['mime']));
    header('Cache-Control: public, max-age=86400');
    header('Content-Length: ' . strlen($data));
    echo $data;
    exit;
}
$imageProps = ['og:image'=>$image, 'og:image:secure_url'=>$image, 'og:image:alt'=>zz_text($book['title'])];
if ($normalize) {
    $imageProps['og:image:type']='image/jpeg';
    $imageProps['og:image:width']='1200';
    $imageProps['og:image:height']='630';
} elseif ($trustedImage) {
    // Some cPanel installations lack GD. Still send the exact original dimensions and MIME.
    $size = zz_cover_info(zz_cover_bytes($originalImage));
    if ($size) {
        $imageProps['og:image:type']=$size['mime'];
        $imageProps['og:image:width']=(string)$size[0];
        $imageProps['og:image:height']=(string)$size[1];
    }
}
$meta = '<link rel="canonical" href="' . zz_esc($canonical) . '">' . "\n";
foreach (array_merge(['og:type'=>'book','og:site_name'=>'ZemZem','og:title'=>$title,'og:description'=>$desc,'og:url'=>$canonical,'og:locale'=>'sq_AL','book:author'=>$author], $imageProps) as $name=>$value) {
    if ($value !== '') $meta .= '<meta property="' . zz_esc($name) . '" content="' . zz_esc($value) . '">' . "\n";
}
foreach (array_unique([$originalImage, $coverImage]) as $fallbackImage) {
    if ($fallbackImage === '' || $fallbackImage === $image) continue;
    $meta .= '<meta property="og:image" content="' . zz_esc($fallbackImage) . '">' . "\n";
    $meta .= '<meta property="og:image:secure_url" content="' . zz_esc($fallbackImage) . '">' . "\n";
    $meta .= '<meta property="og:image:alt" content="' . zz_esc(zz_text($book['title'])) . '">' . "\n";
}
foreach (['twitter:card'=>$image ? 'summary_large_image' : 'summary','twitter:title'=>$title,'twitter:description'=>$desc,'twitter:image'=>$image] as $name=>$value) {
    if ($value !== '') $meta .= '<meta name="' . zz_esc($name) . '" content="' . zz_esc($value) . '">' . "\n";
}
$template = preg_replace_callback('~<title>.*?</title>~is', function() use ($title) { return '<title>' . zz_esc($title) . '</title>'; }, $template, 1);
$template = preg_replace_callback('~<meta\s+name="description"\s+content="[^"]*"\s*/?>~i', function() use ($desc) { return '<meta name="description" content="' . zz_esc($desc) . '">'; }, $template, 1);
echo preg_replace_callback('~</head>~i', function() use ($meta) { return $meta . '</head>'; }, $template, 1);
