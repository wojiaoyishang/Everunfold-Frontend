import { ReceiverSettings } from "./receiver-settings";
import { SenderSettings } from "./sender-settings";

export function MediaMirrorSettings() {
  return (
    <div className="admin-settings-page admin-density-controls">
      <SenderSettings />
      <ReceiverSettings />
    </div>
  );
}
