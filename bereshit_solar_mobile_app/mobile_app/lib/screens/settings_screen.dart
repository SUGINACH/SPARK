import 'package:flutter/material.dart';
import '../services/api_service.dart';

class SettingsScreen extends StatefulWidget {
  final ApiService apiService;
  final VoidCallback onSaved;

  const SettingsScreen({super.key, required this.apiService, required this.onSaved});

  @override
  State<SettingsScreen> createState() => _SettingsScreenState();
}

class _SettingsScreenState extends State<SettingsScreen> {
  final _urlController = TextEditingController();
  final _keyController = TextEditingController();
  final _userController = TextEditingController();
  final _passController = TextEditingController();
  bool _saving = false;
  String? _error;

  @override
  void initState() {
    super.initState();
    _prefill();
  }

  Future<void> _prefill() async {
    final url = await widget.apiService.webAppUrl;
    if (url != null) setState(() => _urlController.text = url);
  }

  Future<void> _save() async {
    final url = _urlController.text.trim();
    final hasLogin = _userController.text.trim().isNotEmpty && _passController.text.isNotEmpty;
    final hasKey = _keyController.text.trim().isNotEmpty;
    if (url.isEmpty || (!hasLogin && !hasKey)) {
      setState(() => _error = 'יש למלא כתובת, וגם שם משתמש וסיסמה (שרת פרטי) או מפתח API (Apps Script).');
      return;
    }
    setState(() { _saving = true; _error = null; });
    try {
      await widget.apiService.saveSettings(
        webAppUrl: url,
        apiKey: hasKey ? _keyController.text : null,
        username: hasLogin ? _userController.text : null,
        password: hasLogin ? _passController.text : null,
      );
      // בדיקת חיבור מיידית - מוודאים שההגדרות תקינות לפני שממשיכים (כולל כניסה בשרת הפרטי)
      await widget.apiService.fetchCustomers();
      if (mounted) widget.onSaved();
    } on ApiException catch (e) {
      setState(() => _error = e.toString());
    } finally {
      if (mounted) setState(() => _saving = false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Directionality(
      textDirection: TextDirection.rtl,
      child: Scaffold(
        appBar: AppBar(title: const Text('הגדרות חיבור')),
        body: Padding(
          padding: const EdgeInsets.all(20),
          child: ListView(
            children: [
              const Text(
                'אפליקציית השטח מתחברת למערכת בראשית סולאר באחת משתי דרכים:\n\n'
                '1. שרת פרטי (מומלץ): כתובת השרת + שם משתמש וסיסמה (כמו בכניסה לאתר). '
                'כל הפעולות עוברות דרך השרת, שמחובר לגיליון.\n'
                '2. Apps Script ישירות: כתובת ה-Web App‏ (/exec) + מפתח API שהוגדר ב-setApiKey_oneTime.',
                style: TextStyle(color: Colors.black54),
              ),
              const SizedBox(height: 20),
              TextField(
                controller: _urlController,
                decoration: const InputDecoration(
                  labelText: 'כתובת השרת',
                  hintText: 'https://spark.example.com (או https://script.google.com/.../exec)',
                  border: OutlineInputBorder(),
                ),
                keyboardType: TextInputType.url,
                textDirection: TextDirection.ltr,
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _userController,
                decoration: const InputDecoration(
                  labelText: 'שם משתמש (שרת פרטי)',
                  border: OutlineInputBorder(),
                ),
                textDirection: TextDirection.ltr,
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _passController,
                decoration: const InputDecoration(
                  labelText: 'סיסמה (שרת פרטי)',
                  border: OutlineInputBorder(),
                ),
                obscureText: true,
                textDirection: TextDirection.ltr,
              ),
              const SizedBox(height: 16),
              TextField(
                controller: _keyController,
                decoration: const InputDecoration(
                  labelText: 'מפתח API (רק לחיבור Apps Script ישירות)',
                  border: OutlineInputBorder(),
                ),
                obscureText: true,
                textDirection: TextDirection.ltr,
              ),
              const SizedBox(height: 20),
              if (_error != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: 12),
                  child: Text(_error!, style: const TextStyle(color: Colors.red)),
                ),
              ElevatedButton(
                onPressed: _saving ? null : _save,
                child: _saving
                    ? const SizedBox(width: 20, height: 20, child: CircularProgressIndicator(strokeWidth: 2))
                    : const Text('שמור ובדוק חיבור'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
