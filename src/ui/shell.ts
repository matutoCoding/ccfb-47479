export { el, ImagingCanvas } from './components';
import { isWebGL2Available } from '../render/DICRenderer';

export function isWebGL2AvailableShim(): boolean {
  return isWebGL2Available();
}
