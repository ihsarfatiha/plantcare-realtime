<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

Route::get('/feedback', function () {
    $items = DB::table('feedback')
        ->orderByDesc('id')
        ->limit(50)
        ->get();

    return response()->json([
        'ok' => true,
        'items' => $items,
    ]);
});

Route::post('/feedback', function (Request $request) {
    $data = $request->all();

    $id = DB::table('feedback')->insertGetId([
        'commodity' => $data['commodity'] ?? ($data['komoditas'] ?? null),
        'predicted_label' => $data['predicted_label'] ?? ($data['prediksi'] ?? ($data['label'] ?? null)),
        'actual_label' => $data['actual_label'] ?? ($data['koreksi'] ?? ($data['seharusnya'] ?? null)),
        'confidence' => isset($data['confidence']) ? (float) $data['confidence'] : null,
        'message' => $data['message'] ?? ($data['pesan'] ?? ($data['catatan'] ?? null)),
        'payload' => json_encode($data),
        'created_at' => now(),
        'updated_at' => now(),
    ]);

    return response()->json([
        'ok' => true,
        'id' => $id,
        'message' => 'Feedback tersimpan ke database.',
    ], 201);
});
