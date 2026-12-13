# پیامک

adapter **کاوه‌نگار** برای کد ورود مشتری آماده است، ولی پیامک تا وقتی `SMS_ENABLED=true` نشود خاموش است و هنوز با پنل واقعی آزمایش نشده.

## راه‌اندازی کاوه‌نگار (کد ورود مشتری)

1. در پنل کاوه‌نگار «سرویس پیشرفته» را فعال و حساب را شارژ کنید.
2. در بخش «اعتبارسنجی» یک الگو بسازید. نام انگلیسی بدون فاصله و `_`، مثلاً `ostadkaranotp`. متن باید `%token` داشته باشد، مثلاً: `کد ورود استادکاران: %token` و در خط بعد `این کد را به هیچ‌کس ندهید.` تا الگو تأیید نشود ارسال نمی‌شود.
3. روی **سرور** (نه در Git و نه در چت): `SMS_ENABLED=true`، `SMS_PROVIDER=kavenegar`، `SMS_API_KEY=<کلید پنل>`، `SMS_OTP_TEMPLATE=<نام الگو>`.
4. جدول `sms_outbox` (migration `20261101170000`) باید در همان دیتابیس باشد؛ پروژه‌ی تست را هم بررسی کنید.
5. hook پیامک Supabase را تنظیم کنید (`docs/customer-auth.md`). Supabase به `localhost` دسترسی ندارد؛ آزمایش واقعی روی نسخه‌ی منتشرشده یا tunnel انجام می‌شود، با شماره‌ای که جزو «Test Phone Numbers» نباشد.

کدهای خطا در `sms_outbox.error_code`: `kavenegar_418` (اعتبار کم)، `kavenegar_424` (الگو یافت نشد یا تأیید نشده)، `kavenegar_426` (سرویس پیشرفته فعال نیست)، `kavenegar_403` (کلید نادرست)، `kavenegar_unreachable` (قطع ارتباط، پاسخ نامعتبر یا بیش از ۳٫۵ ثانیه)، `kavenegar_not_configured` (کلید یا نام الگو خالی یا نادرست)، `kavenegar_delivery_<عدد>` (کاوه‌نگار پیام را مسدود یا ناموفق اعلام کرد). اگر جدول `sms_outbox` نباشد، هیچ ردیفی ثبت و هیچ پیامکی ارسال نمی‌شود.

مهلت کل hook در Supabase حدود ۵ ثانیه است؛ در اولین آزمایش واقعی زمان پاسخ را بررسی کنید.

سایر پیامک‌ها (تکنسین و تخصیص) در این adapter پشتیبانی نمی‌شوند و «failed» ثبت می‌شوند.

## معماری

```
actions/admin/staff.ts ──▶ lib/sms/events.ts ──▶ lib/sms/service.ts (sendSms) ──▶ SmsProvider (adapter)
                                                     │                                  ▲
                                                     ├─ templates.ts (متن فارسی، فقط در حافظه)   │
                                                     └─ outbox.ts (idempotency + وضعیت)   lib/sms/providers/index.ts (ثبت adapterها)
```

| فایل | نقش |
| --- | --- |
| `lib/sms/types.ts` | قراردادها: `SmsProvider`، `SmsOutbox`، `SmsRequest`، `SmsOutcome`، فهرست قالب‌ها |
| `lib/sms/config.ts` | فقط `SMS_ENABLED` و `SMS_PROVIDER` از env سمت سرور (`server-only`) |
| `lib/sms/service.ts` | تنها نقطه‌ی ارسال: `sendSms()`. هرگز throw نمی‌کند، لاگ حداقلی، کنترل تکرار |
| `lib/sms/events.ts` | رویدادهای کسب‌وکار: دعوت تکنسین، لینک رمز، تخصیص جدید، تغییر/لغو |
| `lib/sms/templates.ts` | قالب‌های فارسی و پارامترهای الزامی |
| `lib/sms/outbox.ts` | `nullOutbox` (وقتی پیامک خاموش است) و `databaseOutbox` (جدول `sms_outbox`) |
| `lib/sms/providers/` | `disabled` (پیش‌فرض)، `kavenegar` و registry |
| `supabase/migrations/20261101170000_sms_outbox.sql` | جدول وضعیت ارسال (در دیتابیس واقعی ساخته شده و خالی است؛ تا اتصال پیامک چیزی در آن نوشته نمی‌شود) |

## رفتار پیش‌فرض

- `SMS_ENABLED` پیش‌فرض `false` است؛ `sendSms()` فوراً `skipped/disabled` برمی‌گرداند، به شبکه وصل نمی‌شود و چیزی ثبت نمی‌کند.
- حتی اگر `SMS_ENABLED=true` شود ولی adapter ثبت نشده باشد، نتیجه `skipped/not_configured` است.
- ساخت تکنسین به پیامک وابسته نیست: حساب با رمز اولیه‌ی مدیر ساخته می‌شود. شکست یا غیرفعال بودن پیامک هیچ حساب یا داده‌ای را ناقص یا حذف نمی‌کند.

## امنیت

- کلید و تنظیمات فقط در env سمت سرور (بدون پیشوند `NEXT_PUBLIC_`)؛ `config.ts` و `outbox.ts` با `server-only` از Client Bundle بیرون می‌مانند.
- adapter کلید را خودش هنگام ارسال از `process.env` می‌خواند؛ هیچ‌جا در شیء پیکربندی کپی نمی‌شود.
- لاگ فقط قالب، شماره‌ی ماسک‌شده (`0912***6789`) و نتیجه را می‌نویسد؛ هرگز متن پیام، لینک، کد یا شماره‌ی کامل.
- جدول `sms_outbox` ستونی برای متن، لینک یا شماره‌ی کامل ندارد و RLS آن بسته است (فقط با کلید سرور نوشته می‌شود).
- کنترل تکرار: کلید یکتا مثل `assignment_new:<requestId>:<technicianId>:<assignedAt>`؛ ثبت دوباره‌ی همان کلید `skipped/duplicate` می‌شود.

## برای پیامک‌های تکنسین (هنوز ساخته نشده)

کد ورود مشتری با راه‌اندازی بالای همین صفحه کار می‌کند. دعوت تکنسین، لینک رمز و اعلان تخصیص هنوز ارسال نمی‌شوند:

1. در adapter کاوه‌نگار روش ارسال متن آزاد (با خط فرستنده) یا الگوی تأییدشده برای هر قالب اضافه شود.
2. **لینک امن رمز/دعوت**: با Supabase Auth و `auth.admin.generateLink` (نوع `invite` یا `recovery`) در سرور؛ همراه یک صفحه‌ی تعیین رمز. سپس `notifyTechnicianInvited` / `notifyPasswordLink` صدا زده شود (کامنت «Future SMS hook» در `actions/admin/staff.ts`). لینک ذخیره یا لاگ نمی‌شود.
3. **اعلان تخصیص**: بعد از موفقیت `assignTechnicianAction` در `actions/admin/requests.ts`، شماره‌ی تکنسین خوانده و `notifyAssignment` صدا زده شود. قبل از آن رضایت تکنسین بررسی شود.
4. **ملاحظات**: محدودیت نرخ ارسال، سقف هزینه، سیاست تلاش مجدد و ساعات مجاز ارسال.
