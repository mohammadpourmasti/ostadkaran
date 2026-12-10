import { LegalPage, LegalSection, legalMetadata } from "@/components/legal/legal-page";
import { siteConfig } from "@/lib/site";

const title = "حریم خصوصی";
const intro = "این صفحه توضیح می‌دهد چه اطلاعاتی از شما می‌گیریم و با آن چه می‌کنیم.";

export const metadata = legalMetadata("/privacy", title, `اطلاعاتی که ${siteConfig.name} جمع‌آوری می‌کند و کاربرد آن.`);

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
          <li>مراجع قانونی، در مواردی که قانون الزام کند.</li>
        </ul>
      </LegalSection>
      <LegalSection title="کوکی‌ها">
        <p>سایت برای ماندن در حساب کاربری و نگه‌داشتن سبد خرید (حتی بدون حساب) از کوکی استفاده می‌کند. نشانی اینترنتی (IP) شما ممکن است برای مدت کوتاه و فقط برای جلوگیری از سوءاستفاده به کار رود.</p>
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
