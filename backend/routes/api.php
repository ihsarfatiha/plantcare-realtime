<?php

use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Route;

function makeAdminToken(string $username): string
{
    $secret = config('app.key') ?: 'plantcare-fallback-secret';
    $payload = base64_encode(json_encode([
        'u' => $username,
        'exp' => time() + 86400,
    ]));
    $sig = hash_hmac('sha256', $payload, $secret);
    return $payload.'.'.$sig;
}

function verifyAdminToken(?string $authHeader): bool
{
    if (! $authHeader || ! str_starts_with($authHeader, 'Bearer ')) {
        return false;
    }
    $token = substr($authHeader, 7);
    $parts = explode('.', $token, 2);
    if (count($parts) !== 2) {
        return false;
    }
    [$payload, $sig] = $parts;
    $secret = config('app.key') ?: 'plantcare-fallback-secret';
    if (! hash_equals(hash_hmac('sha256', $payload, $secret), $sig)) {
        return false;
    }
    $data = json_decode(base64_decode($payload), true);
    return is_array($data) && ($data['exp'] ?? 0) > time();
}

Route::post('/admin/login', function (Request $request) {
    $user = (string) $request->input('username', '');
    $pass = (string) $request->input('password', '');

    $expectedUser = env('ADMIN_USER') ?: 'admin';
    $expectedPass = env('ADMIN_PASS') ?: 'plantcare2026';

    if (! hash_equals($expectedUser, $user) || ! hash_equals($expectedPass, $pass)) {
        return response()->json(['ok' => false, 'message' => 'Username atau password salah.'], 401);
    }

    return response()->json([
        'ok' => true,
        'token' => makeAdminToken($user),
    ]);
});

Route::get('/feedback', function (Request $request) {
    if (! verifyAdminToken($request->header('Authorization'))) {
        return response()->json(['ok' => false, 'message' => 'Unauthorized'], 401);
    }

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
        'commodity' => $data['commodity'] ?? ($data['crop'] ?? ($data['komoditas'] ?? null)),
        'predicted_label' => $data['predicted_label'] ?? ($data['label_model'] ?? ($data['prediksi'] ?? ($data['label'] ?? null))),
        'actual_label' => $data['actual_label'] ?? ($data['label_benar'] ?? ($data['koreksi'] ?? ($data['seharusnya'] ?? null))),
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

Route::put('/feedback/{id}', function (Request $request, int $id) {
    if (! verifyAdminToken($request->header('Authorization'))) {
        return response()->json(['ok' => false, 'message' => 'Unauthorized'], 401);
    }

    $updated = DB::table('feedback')
        ->where('id', $id)
        ->update([
            'actual_label' => $request->input('actual_label'),
            'message' => $request->input('message'),
            'updated_at' => now(),
        ]);

    return response()->json(['ok' => (bool) $updated]);
});

Route::delete('/feedback/{id}', function (Request $request, int $id) {
    if (! verifyAdminToken($request->header('Authorization'))) {
        return response()->json(['ok' => false, 'message' => 'Unauthorized'], 401);
    }

    $deleted = DB::table('feedback')->where('id', $id)->delete();
    return response()->json(['ok' => (bool) $deleted]);
});
