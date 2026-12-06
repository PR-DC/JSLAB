/**
 * @file CFITSIO bindings for JSLAB's shared FITS image codec
 * @author Milos Petrasinovic <mpetrasinovic@pr-dc.com>
 * PR-DC, Republic of Serbia
 * info@pr-dc.com
 */

#include <emscripten/emscripten.h>
#include <fitsio.h>
#include <stdlib.h>

/** Reads a FITS image region into the original pixel type, in FITS axis order. */
EMSCRIPTEN_KEEPALIVE int jsl_fits_read_region(void *data, size_t size, int hdu,
    int bitpix, long *first, long *last, long *step, void *output) {
  int datatype;
  switch(bitpix) {
    case BYTE_IMG: datatype = TBYTE; break;
    case SHORT_IMG: datatype = TSHORT; break;
    case LONG_IMG: datatype = TINT; break;
    case LONGLONG_IMG: datatype = TLONGLONG; break;
    case FLOAT_IMG: datatype = TFLOAT; break;
    case DOUBLE_IMG: datatype = TDOUBLE; break;
    default: return BAD_BITPIX;
  }

  fitsfile *file = NULL;
  int status = 0, close_status = 0, any_null = 0;
  fits_open_memfile(&file, "jslab.fits", READONLY, &data, &size, 0, NULL, &status);
  if(file) {
    fits_movabs_hdu(file, hdu, NULL, &status);
    fits_set_bscale(file, 1.0, 0.0, &status);
    fits_read_subset(file, datatype, first, last, step, NULL, output, &any_null, &status);
    fits_close_file(file, &close_status);
  }
  return status ? status : close_status;
}

/** Compresses one image HDU into a new memory file, transferring the output buffer. */
EMSCRIPTEN_KEEPALIVE int jsl_fits_compress_image(void *data, size_t size, int hdu, int compression,
    int rank, long *tiles, float quantize, void **result, size_t *result_size) {
  fitsfile *input = NULL, *output = NULL;
  int status = 0, close_status = 0;
  *result = NULL;
  *result_size = 0;
  fits_open_memfile(&input, "jslab.fits", READONLY, &data, &size, 0, NULL, &status);
  if(!status) fits_movabs_hdu(input, hdu, NULL, &status);
  if(!status) fits_create_memfile(&output, result, result_size, 2880, realloc, &status);
  if(!status) {
    fits_set_compression_type(output, compression, &status);
    if(tiles) fits_set_tile_dim(output, rank, tiles, &status);
    fits_set_quantize_level(output, quantize, &status);
    fits_img_compress(input, output, &status);
  }
  if(output) fits_close_file(output, &close_status);
  if(input) {
    int input_status = 0;
    fits_close_file(input, &input_status);
    if(!close_status) close_status = input_status;
  }
  if(status || close_status) {
    free(*result);
    *result = NULL;
    *result_size = 0;
  }
  return status ? status : close_status;
}
