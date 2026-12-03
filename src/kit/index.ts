import type { KitType } from "../core/genome/kit-types";
import { Calendar } from "./calendar/Calendar";
import { Cards } from "./cards/Cards";
import { Chart } from "./chart/Chart";
import { Clock } from "./clock/Clock";
import { Form } from "./form/Form";
import { List } from "./list/List";
import { Table } from "./table/Table";
import { Text } from "./text/Text";
import { Timer } from "./timer/Timer";
import type { KitPieceComponent } from "./types";

/**
 * One component per kit piece. `custom` is not a kit piece: it is not a
 * KitType, and the renderer handles it itself (sandboxed iframe).
 */
export const KIT_PIECES: Record<KitType, KitPieceComponent> = {
  list: List,
  cards: Cards,
  table: Table,
  chart: Chart,
  calendar: Calendar,
  timer: Timer,
  form: Form,
  text: Text,
  clock: Clock,
};

export type {
  EndCondition,
  KitEvent,
  KitEventType,
  KitPieceComponent,
  KitPieceProps,
  KitRecord,
  PieceState,
  WriteOutcome,
  WriteRequest,
} from "./types";
