<?php
header('Content-Type: application/json; charset=UTF-8');
header('Cache-Control: no-store');
http_response_code(410);
echo json_encode(['ok'=>false,'error'=>'NATIVE_MAIL_ACTIVE']);
