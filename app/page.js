import PageShell from "@/components/layout/PageShell";
import Hero from "@/components/home/Hero";
import EventGrid from "@/components/home/EventGrid";
import DbConnectionError from "@/components/home/DbConnectionError";
import { getEvents } from "@/lib/events";

export default async function HomePage() {
  let events = null;
  let dbError = null;

  try {
    events = await getEvents();
  } catch (error) {
    console.error("HomePage MongoDB error:", error);
    dbError = error;
  }

  if (dbError || !events) {
    return <DbConnectionError message={dbError?.userMessage} />;
  }

  return (
    <PageShell>
      <Hero />
      <EventGrid events={events} />
    </PageShell>
  );
}
