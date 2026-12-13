import { LegalPage, LegalSection, legalMetadata } from "@/components/legal/legal-page";
import { analyticsProviderNames, clarityId } from "@/lib/analytics/config";
import { siteConfig } from "@/lib/site";

const title = "حریم خصوصی";
const intro = "این صفحه توضیح می‌دهد چه اطلاعاتی از شما می‌گیریم و با آن چه می‌کنیم.";

export const metadata = legalMetadata("/privacy", title, `اطلاعاتی که ${siteConfig.name} هنگام درخواست تعمیر، ورود با پیامک و خرید جمع‌آوری می‌کند، کاربرد آن و نحوه نگهداری و حذف آن.`);

export default function PrivacyPage() {
  return (
    <LegalPage path="/privacy" title={title} intro={intro}>
      <LegalSection title="چه اطلاعاتی می‌گیریم">
        <ul>
          <li>درخواست تعمیر: نام، شمارهٔ تماس، نوع و برند دستگاه و شرح مشکل.</li>
          <li>خرید از فروشگاه: شمارهٔ موبایل، نام، نشانی و کد پستی گیرنده و سفارش‌های شما.</li>
        </ul>
      </LegalSection>
      <LegalSection title="کاربرد اطلاعات">
        <p>از این اطلاعات فقط برای انجام تعمیر، ورود به حساب، آماده‌سازی و ارسال سفارش و پاسخ‌گویی به شما استفاده می‌کنیم. اطلاعات شما را نمی‌فروشیم.</p>
      </LegalSection>
      <LegalSection title="در اختیار چه کسانی قرار می‌گیرد">
        <ul>
          <li>کارکنان و تعمیرکارانی که مسئول درخواست یا سفارش شما هستند.</li>
          <li>پست، برای تحویل سفارش.</li>
          <li>سرویس‌دهندهٔ پیامک، برای فرستادن کد ورود.</li>
          <li>سرویس‌دهندگان میزبانی سایت و پایگاه‌داده.</li>
          {analyticsProviderNames.length > 0 && <li>سرویس‌های آمار بازدید (بخش «آمار بازدید»).</li>}
          <li>مراجع قانونی، در مواردی که قانون الزام کند.</li>
        </ul>
      </LegalSection>
      {analyticsProviderNames.length > 0 && (
        <LegalSection title="آمار بازدید">
          <p>
            برای اینکه بدانیم کدام صفحه‌ها به کار بازدیدکنندگان می‌آید، از {analyticsProviderNames.join(" و ")} استفاده می‌کنیم. ابزار آمار کوکی
            خودش را می‌گذارد و اطلاعاتی مانند صفحه‌های دیده‌شده، نوع دستگاه، کلیک‌ها و نشانی اینترنتی (IP) را روی سرورهای خود در خارج از ایران
            پردازش می‌کند.
            {clarityId && " Microsoft Clarity نحوهٔ مرور صفحه (مانند پیمایش، حرکت نشانگر و لمس‌ها) را هم ضبط می‌کند."} نام، شمارهٔ تماس و نشانی
            پستی شما را برای این سرویس‌ها نمی‌فرستیم.
          </p>
        </LegalSection>
      )}
      <LegalSection title="کوکی‌ها">
        <p>
          سایت برای ماندن در حساب کاربری و نگه‌داشتن سبد خرید (حتی بدون حساب) از کوکی استفاده می‌کند.
          {analyticsProviderNames.length > 0 && " سرویس‌های آمار بازدید هم کوکی خودشان را می‌گذارند (بخش «آمار بازدید»)."} خود سایت ممکن است
          نشانی اینترنتی (IP) شما را برای مدت کوتاه و فقط برای جلوگیری از سوءاستفاده به کار ببرد.
        </p>
      </LegalSection>
      <LegalSection title="اصلاح یا حذف اطلاعات">
        <p>
          نام و نشانی‌ها را از بخش «حساب کاربری» ویرایش یا حذف کنید. برای حذف حساب یا سایر اطلاعات با ما تماس بگیرید. سوابقی که نگهداری آن‌ها الزام قانونی
          دارد حذف نمی‌شود.
        </p>
      </LegalSection>
    </LegalPage>
  );
}
