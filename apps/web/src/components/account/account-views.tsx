import { InfoNote } from "@/components/info-note"
import Link from "next/link"
import { buttonVariants } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { cn } from "@/lib/utils"
import { AccountDocumentsView } from "@/components/account/account-documents"
import { AgreementCard } from "@/components/account/agreement-card"
import { PayButton } from "@/components/account/pay-button"
import { neededDocuments, waitingAgreements, type CustomerAccount } from "@/lib/account-portal"
import { clientPaymentDescription, formatDollars, formatDueOn, paidMethodLabel } from "@/lib/payments/money"

function PageHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="mb-6">
      <h1 className="flex items-center gap-1.5 text-2xl font-semibold tracking-tight">
        {title}
        <InfoNote>{description}</InfoNote>
      </h1>
    </div>
  )
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return <p className="text-sm text-muted-foreground">{children}</p>
}

export function AccountHome({ account }: { account: CustomerAccount }) {
  const waiting = waitingAgreements(account)
  const needed = neededDocuments(account)
  const due = account.charges.filter((charge) => charge.status === "due")
  const processing = account.charges.filter((charge) => charge.status === "processing")
  const name = account.fullName || "there"
  const answerCount = account.answers.reduce((total, section) => total + section.fields.length, 0)

  return (
    <div>
      <PageHeading
        title={name}
        description="Agreements to sign, documents to send, payments that are due, and the information already on your account."
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Agreements</CardTitle>
            <CardDescription>
              {waiting.length === 0
                ? "Nothing is waiting on your signature."
                : waiting.length === 1
                  ? "1 agreement is waiting on your signature."
                  : `${waiting.length} agreements are waiting on your signature.`}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <Link className={buttonVariants({ variant: "outline" })} href="/account/agreements">
              Open agreements
            </Link>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Documents</CardTitle>
            <CardDescription>
              {needed.length === 0
                ? "No documents are still needed."
                : needed.length === 1
                  ? "1 document is still needed."
                  : `${needed.length} documents are still needed.`}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-wrap gap-2">
            <Link className={buttonVariants({ variant: "outline" })} href="/account/documents">
              Open documents
            </Link>
            <Link className={buttonVariants()} href="/account/documents">
              Upload a document
            </Link>
          </CardContent>
        </Card>
      </div>
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Payments</CardTitle>
          <CardDescription>
            {due.length === 0
              ? processing.length > 0
                ? "A bank payment is processing."
                : "Nothing is due."
              : due.length === 1
                ? `${formatDollars(due[0]?.amountCents ?? 0)} is due by ${formatDueOn(due[0]?.dueOn ?? "")}.`
                : `${due.length} payments are due.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link className={buttonVariants({ variant: "outline" })} href="/account/payments">
            Open payments
          </Link>
        </CardContent>
      </Card>
      <Card className="mt-4">
        <CardHeader>
          <CardTitle>Your information</CardTitle>
          <CardDescription>
            {answerCount === 0
              ? "Nothing has been filled in yet."
              : answerCount === 1
                ? "1 answer is on file."
                : `${answerCount} answers are on file.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Link className={cn(buttonVariants({ variant: "outline" }))} href="/account/information">
            Review your information
          </Link>
        </CardContent>
      </Card>
    </div>
  )
}

export function AccountAgreements({ account }: { account: CustomerAccount }) {
  return (
    <div>
      <PageHeading
        title="Agreements"
        description="Sign anything that is waiting, and open a copy of anything you have already signed."
      />
      {account.agreements.length === 0 ? (
        <EmptyNote>No agreements yet. When one is sent to you, it will show up here.</EmptyNote>
      ) : (
        <div className="space-y-3">
          {account.agreements.map((agreement) => (
            <AgreementCard key={agreement.id} agreement={agreement} />
          ))}
        </div>
      )}
    </div>
  )
}

export function AccountDocuments({ account }: { account: CustomerAccount }) {
  return (
    <div>
      <PageHeading
        title="Documents"
        description="Files that are still needed, and files already on your account."
      />
      <AccountDocumentsView account={account} />
    </div>
  )
}

export function AccountPayments({ account }: { account: CustomerAccount }) {
  const due = account.charges.filter((charge) => charge.status === "due")
  const processing = account.charges.filter((charge) => charge.status === "processing")
  const paid = account.charges.filter((charge) => charge.status === "paid")
  return (
    <div>
      <PageHeading
        title="Payments"
        description={clientPaymentDescription(account.paymentMethods)}
      />
      {due.length === 0 && processing.length === 0 && paid.length === 0 ? (
        <EmptyNote>Nothing is due.</EmptyNote>
      ) : (
        <div className="space-y-3">
          {due.map((charge) => (
            <Card key={charge.id}>
              <CardHeader>
                <CardTitle>{charge.label}</CardTitle>
                <CardDescription>
                  {formatDollars(charge.amountCents)} · Due by {formatDueOn(charge.dueOn)}
                </CardDescription>
              </CardHeader>
              <CardContent>
                {account.paymentMethods === "none" ? (
                  <p className="text-sm text-muted-foreground">Online payment is off.</p>
                ) : (
                  <PayButton chargeId={charge.id} connected />
                )}
              </CardContent>
            </Card>
          ))}
          {processing.map((charge) => (
            <Card key={charge.id}>
              <CardHeader>
                <CardTitle>{charge.label}</CardTitle>
                <CardDescription>
                  {formatDollars(charge.amountCents)} · Bank payment processing · Due by {formatDueOn(charge.dueOn)}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
          {paid.map((charge) => (
            <Card key={charge.id}>
              <CardHeader>
                <CardTitle>{charge.label}</CardTitle>
                <CardDescription>
                  {formatDollars(charge.amountCents)} paid
                  {paidMethodLabel(charge.paidMethod) ? ` · ${paidMethodLabel(charge.paidMethod)}` : ""} · Due by{" "}
                  {formatDueOn(charge.dueOn)}
                </CardDescription>
              </CardHeader>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}

export function AccountInformation({ account }: { account: CustomerAccount }) {
  return (
    <div>
      <PageHeading
        title="Your information"
        description="Answers already saved on your account. These are read only."
      />
      {account.answers.length === 0 ? (
        <EmptyNote>Nothing has been filled in yet.</EmptyNote>
      ) : (
        <div className="space-y-4">
          {account.answers.map((section) => (
            <Card key={section.id}>
              <CardHeader className="border-b">
                <CardTitle>{section.title}</CardTitle>
              </CardHeader>
              <CardContent>
                <dl className="divide-y">
                  {section.fields.map((field) => (
                    <div key={field.id} className="grid gap-1 py-3 sm:grid-cols-[12rem_minmax(0,1fr)]">
                      <dt className="text-sm text-muted-foreground">{field.label}</dt>
                      <dd className="text-sm">{field.value}</dd>
                    </div>
                  ))}
                </dl>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  )
}
