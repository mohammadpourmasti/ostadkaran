import Link from "next/link";
import { LegalPage, LegalSection, legalMetadata } from "@/components/legal/legal-page";
import { siteConfig } from "@/lib/site";

const title = "تماس با ما";
const intro = "برای ثبت سفارش، پیگیری سفارش، بازگشت کالا یا درخواست تعمیر با استادکاران تماس بگیرید.";

export const metadata = legalMetadata("/contact", title, `نشانی، شماره‌های تماس و ساعت کاری ${siteConfig.name} در اراک.`);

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
