import Link from "next/link";
import { LegalPage, LegalSection, legalMetadata } from "@/components/legal/legal-page";
import { siteConfig, toPersianDigits } from "@/lib/site";

const title = "تماس با ما";
const intro = "برای ثبت سفارش، پیگیری سفارش، بازگشت کالا یا درخواست تعمیر با استادکاران تماس بگیرید.";

export const metadata = legalMetadata("/contact", title, `نشانی، کد پستی، شماره‌های تماس، ایمیل و ساعت کاری ${siteConfig.name} در اراک؛ برای درخواست تعمیر یا پیگیری سفارش فروشگاه با ما در تماس باشید.`);

export default function ContactPage() {
  return (
    <LegalPage path="/contact" title={title} intro={intro}>
      <LegalSection title="شماره‌های تماس">
        <ul>
          {siteConfig.contact.phones.map((phone) => (
            <li key={phone.href}>
              <a href={phone.href} className="inline-flex min-h-8 items-center font-bold text-primary hover:underline">
                <bdi dir="ltr">{phone.display}</bdi>
              </a>
            </li>
          ))}
        </ul>
      </LegalSection>
      <LegalSection title="نشانی">
        <address className="not-italic">{siteConfig.business.address}</address>
        <p>
          کد پستی: <bdi dir="ltr">{toPersianDigits(siteConfig.business.postalCode)}</bdi>
        </p>
      </LegalSection>
      <LegalSection title="ایمیل">
        <p>
          <a href={`mailto:${siteConfig.business.email}`} className="inline-flex min-h-11 items-center break-all font-bold text-primary hover:underline">
            <bdi dir="ltr">{siteConfig.business.email}</bdi>
          </a>
        </p>
      </LegalSection>
      <LegalSection title="ساعت کاری">
        <p>
          {siteConfig.business.hours}
          <br />
          {siteConfig.business.duty}
        </p>
      </LegalSection>
      <LegalSection title="درخواست تعمیر">
        <p>
          برای تعمیر یا نصب لوازم خانگی می‌توانید{" "}
          <Link href={siteConfig.links.repairRequest} className="font-bold text-primary underline">
            فرم درخواست تعمیر
          </Link>{" "}
          را پر کنید.
        </p>
      </LegalSection>
      <LegalSection title="پیگیری سفارش فروشگاه">
        <p>هنگام تماس یا پرداخت، شمارهٔ سفارش را اعلام کنید.</p>
      </LegalSection>
    </LegalPage>
  );
}
