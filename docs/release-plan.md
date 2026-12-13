# طرح انتشار فروشگاه روی ostadkaranarak.ir

وضعیت این سند: **طرح**. هیچ‌کدام از مراحل اجرا نشده است. هر مرحله‌ای که روی دیتابیس اصلی یا سرور اثر دارد، تأیید جداگانه می‌خواهد.

«شما» یعنی صاحب سایت و «Claude» یعنی دستیار. کارهای Claude هم فقط بعد از تأیید شما اجرا می‌شوند.

دانسته‌ها از سرور (بررسی فقط‌خواندنی ۳ دسامبر ۲۰۲۶، پیش از پاک‌سازی و بزرگ کردن دیسک): پوشه `/var/www/ostadkaran`، سرویس `ostadkaran.service` (با کاربر `root`)، Node 24، Nginx روی `127.0.0.1:3000`، فایل تنظیمات `.env.local`، نسخهٔ مستقر `d4dc6f3` (همان `master`)، حافظهٔ واقعی حدود ۷۰۰ مگابایت. این‌ها پیش از انتشار دوباره بررسی می‌شوند.

## مرحلهٔ ۰ — پیش‌نیازها (شما)

- [ ] متن صفحه‌های «قوانین»، «بازگشت کالا» و «حریم خصوصی» را بخوانید و تأیید کنید.
- [ ] کاوه‌نگار: «سرویس پیشرفته» فعال، حساب شارژ، الگوی `%token` **تأییدشده** (`docs/sms-integration.md`).
- [ ] متن «راهنمای پرداخت» (شمارهٔ کارت و نام صاحب حساب) و هزینهٔ ارسال را آماده کنید.
- [ ] نام و عکس و قیمت و موجودی محصولات اولیه (حداکثر ۵۰).
- [ ] یک ساعت کم‌ترافیک برای انتشار انتخاب کنید.

## مرحلهٔ ۱ — کد (Claude)

1. بعد از سبز بودن lint، typecheck، تست‌ها و build، تغییرات روی `feat/shop-catalog` Commit و Push شود (پوشهٔ `.claude/` وارد نشود).
2. Pull Request به `master` ساخته، بررسی و Merge شود (با تأیید شما).
3. شناسهٔ commit نهایی `master` یادداشت شود.

## مرحلهٔ ۲ — پشتیبان دیتابیس اصلی (شما)

اگر پلن Supabase پشتیبان خودکار دارد، در «Database → Backups» وجود یک نسخهٔ تازه را ببینید. در هر حال یک نسخهٔ دستی هم بگیرید. از دکمهٔ «Connect» پروژهٔ **اصلی** رشتهٔ **Session pooler** را بردارید (اتصال مستقیم معمولاً فقط IPv6 است) و **رمز را از داخل آن حذف کنید**. گزینهٔ `-W` رمز را جداگانه می‌پرسد تا در تاریخچهٔ PowerShell نماند:

```powershell
& "C:\Program Files\PostgreSQL\18\bin\pg_dump.exe" "postgresql://<user>@<pooler-host>:5432/postgres" -W -n public -n auth -Fc -f "$HOME\ostadkaran-prod-backup.dump"
```

فایل باید ساخته شده و حجم آن صفر نباشد. اگر دستور خطا داد، تا گرفتن پشتیبان سالم ادامه ندهید. این فایل اطلاعات شخصی مشتریان دارد؛ جای خصوصی نگه دارید. این یک نسخهٔ ایمنی داده است، نه بازگردانی با یک دستور: بازگردانی باید جدول‌به‌جدول (`pg_restore -t`) و با برنامه انجام شود.

## مرحلهٔ ۳ — Migrationهای دیتابیس اصلی (شما، با فایل‌هایی که Claude می‌دهد)

1. فایل `supabase/production-readonly-check.sql` (فقط `SELECT`) را **بلوک‌به‌بلوک** (A تا آخر) اجرا کنید، چون SQL Editor فقط نتیجهٔ آخرین دستور را نشان می‌دهد، و همهٔ نتیجه‌ها را بفرستید. باید جدول‌ها و توابع کارکنان و `sms_outbox` وجود داشته باشند. توابع `tech_*` لازم **نیستند** (`20261118120000_technician_reports` جزو این انتشار نیست).
2. این چهار فایل را **به همین ترتیب**، هر کدام جداگانه، در SQL Editor اجرا کنید و بعد از هر کدام منتظر «Success» بمانید:
   1. `20261207120000_shop_catalog.sql`
   2. `20261207130000_shop_archive_and_limits.sql`
   3. `20261207140000_shop_customers_cart.sql`
   4. `20261209120000_shop_orders_discounts.sql`
3. فایل‌های قدیمی‌تر را دوباره اجرا نکنید. اگر خطایی دیدید، متوقف شوید و متن آن را بفرستید.

هر فایل داخل یک تراکنش است؛ اگر خطا بدهد چیزی از همان فایل نمی‌ماند. این چهار فایل جدول و تابع اضافه می‌کنند و نسخهٔ فعلی سایت با آن‌ها بدون تغییر کار می‌کند.

## روش ساخت و جابه‌جایی (در مرحلهٔ ۴ و ۶ استفاده می‌شود) — Claude

نسخهٔ تازه در پوشه‌ای **کنار** نسخهٔ فعلی ساخته می‌شود تا سایت در حین ساخت روشن بماند. هر جابه‌جایی نام پشتیبان **جداگانه** دارد.

پیش از اجرا، نشانه‌های `<...>` را جایگزین کنید: `<repo-url>` نشانی مخزن GitHub، `<commit>` شناسه‌ای که در مرحلهٔ ۱ یادداشت شد، و `<backup>` از جدول پایین. دستورها را **یکی‌یکی** اجرا کنید و با اولین خطا متوقف شوید. این بخش خودش یک مرحله نیست؛ مرحله‌های ۴ و ۶ از آن استفاده می‌کنند.

**الف) ساخت.** اگر `/var/www/ostadkaran-next` از تلاش قبلی مانده، متوقف شوید. بعد از اطمینان از این‌که سایت روشن نیست، با تأیید شما تغییر نام داده یا حذف می‌شود.

```bash
cd /var/www && test ! -e ostadkaran-next && git clone <repo-url> ostadkaran-next && cd ostadkaran-next && git checkout <commit> && cp -p ../ostadkaran/.env.local .env.local && git log -1 --oneline
```

مقدار `SHOP_PUBLIC_ENABLED` را فقط در همین فایل تازه (`/var/www/ostadkaran-next/.env.local`) تنظیم کنید، نه در فایل سایت روشن:

```bash
nano /var/www/ostadkaran-next/.env.local
```

```bash
cd /var/www/ostadkaran-next && npm ci && NODE_OPTIONS=--max-old-space-size=1024 nice -n 10 npm run build && chown -R --reference=/var/www/ostadkaran /var/www/ostadkaran-next
```

- هنگام `build` همین مقدارها لازم‌اند: `NEXT_PUBLIC_SITE_URL`، `NEXT_PUBLIC_SUPABASE_URL`، `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`، `SUPABASE_SECRET_KEY` و `SHOP_PUBLIC_ENABLED`.
- **خطر:** ساخت روی این سرور کم‌حافظه ممکن است سایت فعلی را کند کند. اگر شکست خورد، ادامه ندهید؛ ساخت به یک محیط Linux بیرون از سرور (مثلاً Docker روی کامپیوتر شما) منتقل می‌شود.
- اگر سرور به GitHub دسترسی `git` ندارد، فایل‌ها با `git archive` فرستاده می‌شوند.

**ب) آزمایش پیش از جابه‌جایی** روی درگاه دیگر. باید `200` ببینید:

```bash
cd /var/www/ostadkaran-next && (timeout 60 npm run start -- --hostname 127.0.0.1 --port 3001 &) && sleep 20 && curl -sI http://127.0.0.1:3001/ | head -1
```

**ج) جابه‌جایی** (چند ثانیه قطعی). `<backup>` در جدول پایین آمده است. اگر نسخهٔ تازه ساخته نشده یا `<backup>` از قبل وجود داشته باشد، دستور هیچ کاری نمی‌کند و چیزی چاپ نمی‌شود:

```bash
cd /var/www && test -f ostadkaran-next/.next/BUILD_ID && test ! -e <backup> && mv -T ostadkaran <backup> && mv -T ostadkaran-next ostadkaran && systemctl restart ostadkaran && sleep 5 && systemctl is-active ostadkaran && curl -sI http://127.0.0.1:3000/ | head -1
```

| مرحله | `<backup>` | محتوای پشتیبان |
| --- | --- | --- |
| ۴ | `ostadkaran-d4dc6f3` | سایت فعلی، دست‌نخورده |
| ۶ | `ostadkaran-shopoff` | نسخهٔ تازه با فروشگاه خاموش |

## مرحلهٔ ۴ — انتشار با فروشگاه خاموش (Claude)

اول وضعیت سرور (فقط خواندنی):

```bash
free -m; swapon --show; df -h /; node -v; ls -a /var/www /var/www/ostadkaran; systemctl cat ostadkaran; cd /var/www/ostadkaran && git log -1 --oneline && git remote -v
```

در خروجی، کاربر سرویس (`User=`)، `WorkingDirectory`، `EnvironmentFile`، وجود Swap و فایل‌های `.env*` دیگر بررسی شوند. بدون Swap ساخت انجام نشود.

بعد «روش ساخت و جابه‌جایی» با `SHOP_PUBLIC_ENABLED=false` اجرا شود.

نتیجهٔ درست: صفحهٔ اصلی، فرم درخواست تعمیر (یک درخواست آزمایشی)، کدهای خطا، `/contact`، `/terms`، `/returns`، `/privacy` و پنل مدیریت کار می‌کنند؛ `/shop` و `/account` خطای ۴۰۴ می‌دهند و لینک فروشگاه دیده نمی‌شود.

بعد **شما** در پنل: دسته‌ها، محصولات و عکس‌ها (بررسی کنید عکس آپلود و دیده شود) و «فروشگاه ← تنظیمات» را کامل کنید.

## مرحلهٔ ۵ — پیامک و ورود مشتری (شما)

این مرحله را **درست پیش از مرحلهٔ ۶** انجام دهید: با روشن شدن ورود پیامکی، حتی با فروشگاه خاموش هم می‌شود درخواست کد فرستاد و هزینهٔ پیامک ساخت.

1. در Supabase پروژهٔ **اصلی** (`docs/customer-auth.md`): Phone را فعال کنید، اعتبار کد ۳۰۰ ثانیه، سقف «SMS messages sent» را متناسب با بودجه بگذارید و Hook «Send SMS» از نوع HTTPS به `https://ostadkaranarak.ir/api/auth/sms-hook` بسازید و Secret آن را بردارید. «Test Phone Numbers» نگذارید.
2. این مقدارها را **خودتان** در `/var/www/ostadkaran/.env.local` بنویسید (نه در Git و نه در چت):

   ```
   SMS_ENABLED=true
   SMS_PROVIDER=kavenegar
   SMS_API_KEY=<کلید کاوه‌نگار>
   SMS_OTP_TEMPLATE=<نام الگوی تأییدشده>
   SUPABASE_AUTH_SMS_HOOK_SECRET=<مقدار نمایش‌داده‌شده در Supabase>
   TRUSTED_IP_HEADER=x-real-ip
   ```

3. سرویس را دوباره راه‌اندازی کنید:

   ```bash
   systemctl restart ostadkaran
   ```

`TRUSTED_IP_HEADER` فقط وقتی درست است که Nginx خط `proxy_set_header X-Real-IP $remote_addr;` را داشته باشد (بررسی می‌شود). ورود مشتری را تا بعد از مرحلهٔ ۶ نمی‌شود آزمایش کرد.

## مرحلهٔ ۶ — روشن کردن فروشگاه (Claude، بعد آزمایش با شما)

«روش ساخت و جابه‌جایی» دوباره اجرا شود، این بار با `SHOP_PUBLIC_ENABLED=true` و پشتیبان `ostadkaran-shopoff`. فقط Restart کافی نیست، چون صفحه‌ها در زمان ساخت تعیین می‌شوند.

نتیجهٔ درست: `/shop` باز می‌شود، لینک «فروشگاه» در کامپیوتر و موبایل دیده می‌شود و `/sitemap.xml` صفحه‌های فروشگاه را دارد.

آزمایش با شمارهٔ خودتان:

1. ورود با پیامک واقعی؛ زمان رسیدن کد و `sms_outbox` را ببینید (مهلت hook حدود ۵ ثانیه است).
2. افزودن به سبد، ثبت سفارش، تأیید پرداخت در پنل، ارسال و تحویل.
3. یک سفارش دیگر و لغو آن؛ بازگشت موجودی.

بعد از این مرحله درخواست اینماد را ثبت کنید. زرین‌پال (فاز ۴) بعد از اینماد.

## بازگشت (Rollback)

هیچ‌کدام ساخت دوباره نمی‌خواهد. اگر دستوری هیچ خروجی و اثری نداشت، یکی از شرط‌هایش برقرار نیست (مثلاً پوشهٔ `...-failed` از دفعهٔ قبل مانده است)؛ پوشه‌ها را با `ls /var/www` بررسی کنید.

- **فقط فروشگاه مشکل دارد** (برگشت به نسخهٔ تازه با فروشگاه خاموش). پوشهٔ `ostadkaran-shopoff` تنظیمات پیامک مرحلهٔ ۵ را **دارد**، پس دستور زیر پیامک را هم خاموش می‌کند:

  ```bash
  cd /var/www && test ! -e ostadkaran-failed-shop && test -d ostadkaran-shopoff && mv -T ostadkaran ostadkaran-failed-shop && mv -T ostadkaran-shopoff ostadkaran && sed -i 's/^SMS_ENABLED=.*/SMS_ENABLED=false/' ostadkaran/.env.local && systemctl restart ostadkaran && grep '^SMS_ENABLED=' ostadkaran/.env.local
  ```

  باید `SMS_ENABLED=false` ببینید. در Supabase هم Phone و Hook را خاموش کنید. پیش از تلاش دوباره برای مرحلهٔ ۶، هر دو و `SMS_ENABLED=true` دوباره روشن شوند.

- **کل نسخهٔ تازه مشکل دارد** (برگشت به سایت امروز):

  ```bash
  cd /var/www && test ! -e ostadkaran-failed && test -d ostadkaran-d4dc6f3 && mv -T ostadkaran ostadkaran-failed && mv -T ostadkaran-d4dc6f3 ostadkaran && systemctl restart ostadkaran
  ```

  اگر ورود پیامکی روشن شده بود، Phone و Hook را هم در Supabase خاموش کنید.

- **فقط پیامک مشکل دارد:** `SMS_ENABLED=false` و `systemctl restart ostadkaran`؛ ورود مشتری بسته می‌شود و سایت تعمیرات کار می‌کند.
- دیتابیس را برنگردانید مگر اینکه داده خراب شده باشد؛ نسخهٔ قبلی سایت با جدول‌های تازه کار می‌کند.

## بعد از انتشار

- تا دو روز: `journalctl -u ostadkaran -n 100`، `free -m`، `df -h /`، ردیف‌های `failed` در `sms_outbox`.
- پوشه‌های `ostadkaran-d4dc6f3` و `ostadkaran-shopoff` تا یک هفته بمانند (پیش از ساخت، فضای دیسک بررسی شود)، بعد با تأیید شما حذف شوند.
