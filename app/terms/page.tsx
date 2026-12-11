import Link from "next/link";
import { LegalPage, LegalSection, legalMetadata } from "@/components/legal/legal-page";
import { siteConfig } from "@/lib/site";

const title = "قوانین و مقررات";
const intro = "استفاده از این سایت و خرید از فروشگاه استادکاران به معنی پذیرش شرایط زیر است.";

export const metadata = legalMetadata("/terms", title, `قوانین استفاده از سایت و خرید از فروشگاه ${siteConfig.name}.`);

export default function TermsPage() {
  return (
    <LegalPage path="/terms" title={title} intro={intro}>
      <LegalSection title="دربارهٔ ما">
        <p>
          {siteConfig.name} با {siteConfig.business.experienceYears} سال سابقه، تعمیر و نصب لوازم خانگی در اراک و استان مرکزی انجام می‌دهد و در
          فروشگاه خود قطعات یدکی و کالای مصرفی لوازم خانگی می‌فروشد. نشانی: {siteConfig.business.address}.
        </p>
      </LegalSection>
      <LegalSection title="حساب کاربری">
        <ul>
          <li>ثبت سفارش با شمارهٔ موبایل و کد تأیید پیامکی انجام می‌شود.</li>
          <li>درستی نام، شمارهٔ تماس، نشانی و کد پستی گیرنده بر عهدهٔ خریدار است.</li>
        </ul>
      </LegalSection>
      <LegalSection title="قیمت، سفارش و پرداخت">
        <ul>
          <li>قیمت‌ها به تومان است. مبلغ نهایی، شامل تخفیف‌ها و هزینهٔ ارسال، پیش از ثبت سفارش نشان داده می‌شود.</li>
          <li>با ثبت سفارش، موجودی کالا برای مدت محدودی که در صفحهٔ سفارش نوشته می‌شود رزرو می‌شود.</li>
          <li>راهنمای پرداخت در صفحهٔ سفارش نشان داده می‌شود. سفارشی که در مهلت رزرو پرداخت و تأیید نشود لغو می‌شود.</li>
          <li>اگر وجهی واریز کرده‌اید و سفارش لغو یا منقضی شده است، با شمارهٔ سفارش با ما تماس بگیرید؛ سفارش دوباره ثبت می‌شود یا مبلغ برمی‌گردد.</li>
          <li>هر سفارش حداکثر یک کد تخفیف می‌پذیرد و کد تخفیف شرایط و مهلت خودش را دارد.</li>
          <li>اگر کالایی پس از پرداخت قابل تأمین نباشد، با شما تماس می‌گیریم و مبلغ دریافتی برمی‌گردد.</li>
        </ul>
      </LegalSection>
      <LegalSection title="ارسال">
        <p>سفارش‌ها با پست به سراسر کشور ارسال می‌شوند. هزینهٔ ارسال در مرحلهٔ تکمیل خرید نشان داده می‌شود و اگر برای مرسوله کد رهگیری ثبت شود، در صفحهٔ سفارش نشان داده می‌شود.</p>
      </LegalSection>
      <LegalSection title="سازگاری قطعه با دستگاه">
        <p>پیش از خرید قطعه، مدل دستگاه خود را با مشخصات محصول مطابقت دهید. اگر مطمئن نیستید، قبل از ثبت سفارش با ما تماس بگیرید.</p>
      </LegalSection>
      <LegalSection title="بازگشت کالا">
        <p>
          شرایط انصراف و بازگشت کالا در صفحهٔ{" "}
          <Link href="/returns" className="font-bold text-primary underline">
            شرایط بازگشت کالا
          </Link>{" "}
          آمده است.
        </p>
      </LegalSection>
      <LegalSection title="قوانین حاکم">
        <p>خرید از این فروشگاه تابع قانون تجارت الکترونیکی و قانون حمایت از حقوق مصرف‌کنندگان جمهوری اسلامی ایران است. ابتدا موضوع را با ما در میان بگذارید تا رسیدگی کنیم.</p>
      </LegalSection>
    </LegalPage>
  );
}
