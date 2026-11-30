import { FailureView } from "@/themes/argon/failure/failure-view";
import "./not-found.css";

export default function NotFound() {
  return (
    <div data-not-found-page>
      <FailureView status={404} embedded={false} />
    </div>
  );
}
