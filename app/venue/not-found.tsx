import { EventNotFound } from "@/components/events/EventNotFound";

// The venue layout asks for the event, so its 404 is drawn by this page one level up.
export default function NotFound() {
  return <EventNotFound lead="This venue link does not match any event. Check it against your invitation or flyer." />;
}
