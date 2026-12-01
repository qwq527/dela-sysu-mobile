import 'package:material_ui/material_ui.dart';

/// 视觉基线对齐 DSH 的 design-platform token：
/// 白底 / 中性蓝灰文字 / 1px 细边 / 蓝色强调，圆角与字号也更克制。
class DelaTheme {
  static const Color seed = Color(0xFF4176E6);

  /// 六套强调色：默认是 DSH 的 deepseek 蓝。
  static const accents = <Color>[
    Color(0xFF4176E6),
    Color(0xFF7C3AED),
    Color(0xFF0D9488),
    Color(0xFF16A34A),
    Color(0xFFDD8629),
    Color(0xFFEF4444),
  ];

  static const accentNames = ['深海蓝', '紫罗兰', '青绿', '松绿', '琥珀', '朱红'];

  static const Color _lightBg = Color(0xFFFFFFFF);
  static const Color _lightSurface = Color(0xFFFFFFFF);
  static const Color _lightSoft = Color(0xFFF5F7FA);
  static const Color _lightOutline = Color(0x14000000);
  static const Color _lightText = Color(0xFF0F1115);
  static const Color _lightTextSoft = Color(0xFF61666B);
  static const Color _lightCaption = Color(0xFF81858C);

  static const Color _darkBg = Color(0xFF151517);
  static const Color _darkSurface = Color(0xFF1B1B1C);
  static const Color _darkSoft = Color(0xFF232325);
  static const Color _darkOutline = Color(0x1AFFFFFF);
  static const Color _darkText = Color(0xFFF5F7FA);
  static const Color _darkTextSoft = Color(0xFFA2A4A6);

  static ThemeData light({Color accentColor = seed}) => _build(
    brightness: Brightness.light,
    bg: _lightBg,
    surface: _lightSurface,
    soft: _lightSoft,
    outline: _lightOutline,
    onSurface: _lightText,
    onSoft: _lightTextSoft,
    caption: _lightCaption,
    primary: accentColor,
  );

  static ThemeData dark({Color accentColor = const Color(0xFF7AAAFF)}) => _build(
    brightness: Brightness.dark,
    bg: _darkBg,
    surface: _darkSurface,
    soft: _darkSoft,
    outline: _darkOutline,
    onSurface: _darkText,
    onSoft: _darkTextSoft,
    caption: _darkTextSoft,
    primary: accentColor,
  );

  static ThemeData _build({
    required Brightness brightness,
    required Color bg,
    required Color surface,
    required Color soft,
    required Color outline,
    required Color onSurface,
    required Color onSoft,
    required Color caption,
    required Color primary,
  }) {
    final isDark = brightness == Brightness.dark;
    final scheme = ColorScheme(
      brightness: brightness,
      primary: primary,
      onPrimary: Colors.white,
      primaryContainer: soft,
      onPrimaryContainer: onSurface,
      secondary: primary,
      onSecondary: Colors.white,
      secondaryContainer: soft,
      onSecondaryContainer: onSurface,
      tertiary: const Color(0xFF0D9488),
      onTertiary: Colors.white,
      error: const Color(0xFFEC1313),
      onError: Colors.white,
      surface: surface,
      onSurface: onSurface,
      surfaceContainerHighest: soft,
      onSurfaceVariant: onSoft,
      outline: caption,
      outlineVariant: outline,
    );

    return ThemeData(
      useMaterial3: true,
      brightness: brightness,
      colorScheme: scheme,
      scaffoldBackgroundColor: bg,
      fontFamilyFallback: const ['PingFang SC', 'Microsoft YaHei', 'Noto Sans SC'],
      appBarTheme: AppBarTheme(
        backgroundColor: Colors.transparent,
        surfaceTintColor: Colors.transparent,
        elevation: 0,
        centerTitle: false,
        titleTextStyle: TextStyle(
          fontSize: 17,
          fontWeight: FontWeight.w600,
          color: onSurface,
          letterSpacing: -0.2,
        ),
      ),
      dividerColor: outline,
      snackBarTheme: SnackBarThemeData(
        behavior: SnackBarBehavior.floating,
        backgroundColor: isDark ? const Color(0xFF2C2C2E) : const Color(0xFF0F1115),
        contentTextStyle: const TextStyle(color: Colors.white, fontSize: 13),
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
      ),
      inputDecorationTheme: InputDecorationTheme(
        filled: true,
        fillColor: soft,
        isDense: true,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(10), borderSide: BorderSide.none),
        enabledBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide.none,
        ),
        focusedBorder: OutlineInputBorder(
          borderRadius: BorderRadius.circular(10),
          borderSide: BorderSide(color: primary, width: 1),
        ),
      ),
      cardTheme: CardThemeData(
        elevation: 0,
        margin: EdgeInsets.zero,
        color: surface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(12),
          side: BorderSide(color: outline),
        ),
      ),
      filledButtonTheme: FilledButtonThemeData(
        style: FilledButton.styleFrom(
          minimumSize: const Size.fromHeight(44),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
          textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w600),
        ),
      ),
      outlinedButtonTheme: OutlinedButtonThemeData(
        style: OutlinedButton.styleFrom(
          minimumSize: const Size.fromHeight(42),
          side: BorderSide(color: outline),
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
        ),
      ),
      textButtonTheme: TextButtonThemeData(
        style: TextButton.styleFrom(
          shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(8)),
          textStyle: const TextStyle(fontWeight: FontWeight.w500, fontSize: 13),
        ),
      ),
      navigationBarTheme: NavigationBarThemeData(
        backgroundColor: surface,
        indicatorColor: soft,
        height: 62,
        elevation: 0,
        labelTextStyle: WidgetStatePropertyAll(
          TextStyle(fontSize: 11, fontWeight: FontWeight.w500, color: onSoft),
        ),
      ),
      bottomSheetTheme: BottomSheetThemeData(
        backgroundColor: surface,
        surfaceTintColor: Colors.transparent,
        shape: const RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(16)),
        ),
      ),
      dialogTheme: DialogThemeData(
        backgroundColor: surface,
        surfaceTintColor: Colors.transparent,
        shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(14)),
      ),
    );
  }
}

String formatClock(DateTime time) {
  final local = time.toLocal();
  String two(int value) => value.toString().padLeft(2, '0');
  return '${two(local.hour)}:${two(local.minute)}';
}

String formatRelative(DateTime time) {
  final diff = DateTime.now().difference(time);
  if (diff.inMinutes < 1) return '刚刚';
  if (diff.inHours < 1) return '${diff.inMinutes} 分钟前';
  if (diff.inDays < 1) return '${diff.inHours} 小时前';
  if (diff.inDays < 7) return '${diff.inDays} 天前';
  final local = time.toLocal();
  return '${local.month}月${local.day}日';
}
