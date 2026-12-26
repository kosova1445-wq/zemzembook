<?php
declare(strict_types=1);
// Temporary migration endpoint retired after verified transfer.
http_response_code(404);
header('Cache-Control: no-store');
header('Content-Type: application/json');
echo '{"error":"NOT_FOUND"}';
