<?php

require __DIR__ . '/vendor/autoload.php';

$app = require __DIR__ . '/bootstrap/app.php';
$app->make(Illuminate\Contracts\Console\Kernel::class)->bootstrap();

$keys = [
    'site_name',
    'site_description',
    'theme_color',
    'navbar_color',
    'sidebar_color',
    'color_mode',
    'home_pic_url',
    'transparent_navbar',
    'hide_intro',
    'copyright_text',
];

$rows = DB::table('options')
    ->whereIn('option_name', $keys)
    ->pluck('option_value', 'option_name');

echo json_encode($rows, JSON_UNESCAPED_UNICODE | JSON_PRETTY_PRINT), PHP_EOL;
