/**
 * Helper for downloading the turnkey Blender 4.x MPFB2 Digital Human Export Kit
 * directly from the BIKINI Physics & Studio dock.
 */

export const BLENDER_MPFB2_SCRIPT_URL = '/blender-kit/bikini_mpfb2_export.py';
export const BLENDER_MPFB2_GUIDE_URL = '/blender-kit/BLENDER_MPFB2_WORKFLOW.md';

export function downloadBlenderMpfb2Kit(): void {
  const link = document.createElement('a');
  link.href = BLENDER_MPFB2_SCRIPT_URL;
  link.download = 'bikini_mpfb2_export.py';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
