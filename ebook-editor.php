<?php
// Superseded by the native, MFA-protected ebook-editorial route.
http_response_code(404);
header('Content-Type: application/json; charset=utf-8');
echo '{"error":"NOT_FOUND"}';
