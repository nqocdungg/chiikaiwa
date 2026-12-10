/** @param {unknown} error */
export function mediaDeviceError(error) {
  const name =
    error && typeof error === 'object' && 'name' in error ? error.name : '';
  if (
    name === 'NotAllowedError' ||
    name === 'PermissionDeniedError' ||
    name === 'SecurityError'
  )
    return 'Trình duyệt từ chối thiết bị. Kiểm tra quyền ở thanh địa chỉ; bạn vẫn có thể chat và rời phòng.';
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError')
    return 'Không tìm thấy thiết bị. Bạn vẫn có thể tiếp tục không mic/camera.';
  return 'Không bật được thiết bị. Kiểm tra thiết bị đang được ứng dụng khác sử dụng.';
}
