// JSLAB - native-module-wasm.cpp
// Author: Milos Petrasinovic <mpetrasinovic@prdc.rs>
// PR-DC, Republic of Serbia
// info@prdc.rs
// --------------------

#include <cmath>
#include <complex>
#include <numeric>
#include <vector>

#ifdef __EMSCRIPTEN__
#include <emscripten/emscripten.h>
#else
#define EMSCRIPTEN_KEEPALIVE
#endif

#include "native-module-core.h"
#include "geometry-disk-core.h"
#include "control-core.h"
#include "control-margin.h"

extern "C" {

EMSCRIPTEN_KEEPALIVE
int nm_rational(const double* values, int count, double tolerance, double* fractions) {
  if(count < 0 || std::isnan(tolerance) || tolerance < 0.0) return 0;
  for(int index = 0; index < count; index++) {
    if(!native_module_core::rational(values[index], tolerance, fractions + 2 * index)) return 0;
  }
  return 1;
}

EMSCRIPTEN_KEEPALIVE
int nm_page_product(const double* left, const double* right, int rows, int shared,
    int columns, int scalar_side, int complex, double* output) {
  if(rows < 0 || shared < 0 || columns < 0 || scalar_side < 0 || scalar_side > 2) return 0;
  if(rows == 0 || columns == 0) return 1;
  if(complex) {
    using Value = std::complex<double>;
    const std::size_t length = static_cast<std::size_t>(rows) * columns;
    const std::size_t left_length = scalar_side == 1 ? 1 :
      (scalar_side == 2 ? length : static_cast<std::size_t>(rows) * shared);
    const std::size_t right_length = scalar_side == 2 ? 1 :
      (scalar_side == 1 ? length : static_cast<std::size_t>(shared) * columns);
    std::vector<Value> left_page(left_length), right_page(right_length), product(length);
    for(std::size_t index = 0; index < left_length; index++) left_page[index] = Value(left[2 * index], left[2 * index + 1]);
    for(std::size_t index = 0; index < right_length; index++) right_page[index] = Value(right[2 * index], right[2 * index + 1]);
    native_module_core::matrixPageProduct(left_page.data(), right_page.data(), rows, shared, columns,
      scalar_side, product.data());
    for(std::size_t index = 0; index < length; index++) {
      output[2 * index] = product[index].real();
      output[2 * index + 1] = product[index].imag();
    }
  } else {
    native_module_core::matrixPageProduct(left, right, rows, shared, columns, scalar_side, output);
  }
  return 1;
}

EMSCRIPTEN_KEEPALIVE
int nm_descriptive(const double* input, int length, int operation, int flag,
    int omit_nan, double* output) {
  return native_module_core::descriptive(input, length, operation, flag, omit_nan != 0, output);
}

EMSCRIPTEN_KEEPALIVE
void nm_quantiles(const double* input, int length, const double* probabilities, int count, int method, double* output) {
  native_module_core::quantiles(input, length, probabilities, count, method, output);
}

EMSCRIPTEN_KEEPALIVE
double nm_distribution(int operation, double x, double a, double b, int upper) {
  return native_module_core::distribution(operation, x, a, b, upper != 0);
}

EMSCRIPTEN_KEEPALIVE
void nm_t_test(const double* x, int nx, const double* y, int ny, double center,
    int method, int tail, double alpha, double* output) {
  native_module_core::tTest(x, nx, y, ny, center, method, tail, alpha, output);
}

EMSCRIPTEN_KEEPALIVE
double nm_gaussian_density(const double* x, int length, double query, double bandwidth) {
  double sum = 0.0;
  for(int index = 0; index < length; index++) {
    const double z = (query - x[index]) / bandwidth;
    sum += std::exp(-0.5 * z * z);
  }
  return (sum / length / std::sqrt(2.0 * std::acos(-1.0))) / bandwidth;
}

EMSCRIPTEN_KEEPALIVE
void nm_rank_correlation(double* x, int length, int rank, double alpha, double* output) {
  if(rank) {
    for(int col = 0; col < 2; col++) {
      double* values = x + col * length;
      if(std::any_of(values, values + length, [](double value) { return std::isnan(value); })) continue;
      std::vector<int> order(length);
      std::iota(order.begin(), order.end(), 0);
      std::stable_sort(order.begin(), order.end(), [values](int a, int b) { return values[a] < values[b]; });
      for(int first = 0; first < length;) {
        int last = first + 1;
        while(last < length && values[order[first]] == values[order[last]]) last++;
        for(int index = first; index < last; index++) values[order[index]] = (first + last + 1.0) / 2.0;
        first = last;
      }
    }
  }
  native_module_core::columnAssociation<double>(x, nullptr, length, 2, true, 0, 0, alpha, output);
}

EMSCRIPTEN_KEEPALIVE
double nm_rescale(double value, double low, double high, double first, double last) {
  if(std::isnan(value) || std::isnan(first) || std::isnan(last)) {
    return std::numeric_limits<double>::quiet_NaN();
  }
  if(first == last) return std::isfinite(first) && std::isfinite(low) && std::isfinite(high) ?
    low : std::numeric_limits<double>::quiet_NaN();
  if(value <= first) return low;
  if(value >= last) return high;
  const double range = last - first;
  const double t = std::isinf(range) && std::isfinite(first) && std::isfinite(last) ?
    (value / 2.0 - first / 2.0) / (last / 2.0 - first / 2.0) : (value - first) / range;
  return (1.0 - t) * low + t * high;
}

EMSCRIPTEN_KEEPALIVE
int nm_sgolay(const double* x, int length, int degree, int frame, const double* weights, double* output) {
  using namespace Eigen;
  MatrixXd design(frame, degree + 1), weighted(frame, degree + 1);
  VectorXd roots(frame);
  for(int row = 0; row < frame; row++) {
    const double position = frame == 1 ? 0.0 : (2.0 * row / (frame - 1.0)) - 1.0;
    design(row, 0) = 1.0;
    for(int col = 1; col <= degree; col++) design(row, col) = design(row, col - 1) * position;
    roots[row] = std::sqrt(weights[row]);
    weighted.row(row) = design.row(row) * roots[row];
  }
  ColPivHouseholderQR<MatrixXd> qr(weighted);
  if(qr.rank() < degree + 1) return 0;
  const MatrixXd kernel = design * qr.solve(roots.asDiagonal().toDenseMatrix());
  for(int index = 0; index < length; index++) {
    const int begin = std::clamp(index - frame / 2, 0, length - frame);
    output[index] = kernel.row(index - begin).dot(Map<const VectorXd>(x + begin, frame));
  }
  return 1;
}

EMSCRIPTEN_KEEPALIVE
int nm_decision_tree(const double* x, const double* y, int rows, int columns, int classes,
    int min_leaf, int min_parent, int max_splits, const double* priority, int features, double* output) {
  return native_module_core::decisionTree(x, y, rows, columns, classes,
    min_leaf, min_parent, max_splits, priority, features, output);
}

EMSCRIPTEN_KEEPALIVE
void nm_gaussian_bayes_fit(const double* x, const double* y, int rows, int columns, int classes, double* output) {
  native_module_core::gaussianBayesFit(x, y, rows, columns, classes, output);
}

EMSCRIPTEN_KEEPALIVE
void nm_gaussian_bayes_predict(const double* x, const double* model, int rows, int columns, int classes, double* output) {
  native_module_core::gaussianBayesPredict(x, rows, columns, model, classes, output);
}

EMSCRIPTEN_KEEPALIVE
void nm_linkage(const double* input, int rows, int method, double* output) {
  native_module_core::hierarchicalLinkage(input, rows, method, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_roc(const double* labels, const double* scores, int length, double* output) {
  return native_module_core::rocCurve(labels, scores, length, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_column_association(const double* input, const double* imaginary, int rows, int columns, int correlation,
    int flag, int missing, double alpha, double* output) {
  if(imaginary) return native_module_core::columnAssociation<std::complex<double>>(
    input, imaginary, rows, columns, correlation != 0, flag, missing, alpha, output);
  return native_module_core::columnAssociation<double>(
    input, nullptr, rows, columns, correlation != 0, flag, missing, alpha, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_least_squares(int (*evaluate)(const double*, double*, double*), const double* initial,
    const double* lower, const double* upper, const double* residual, const double* jacobian,
    int parameters, int samples, const double* options, const double* differences, const double* typical,
    double* output) {
  return native_module_core::leastSquares(evaluate, initial, lower, upper, residual, jacobian,
    parameters, samples, options, differences, typical, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_pairwise_distances(const double* left, const double* right, int left_rows, int right_rows,
    int columns, int metric, double power, const double* parameter, int condensed, double* output) {
  return native_module_core::pairwiseDistances(left, right, left_rows, right_rows, columns,
    metric, power, parameter, condensed != 0, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_principal_components(const double* input, const double* weights, const double* variable_weights,
    int rows, int columns, int count, int degrees, int centered, int eigen, int pairwise, int variance, double* output) {
  return native_module_core::principalComponents(input, weights, variable_weights, rows, columns, count,
    degrees, centered != 0, eigen != 0, pairwise != 0, variance != 0, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_quaternion_operation(int operation, const double* left, const double* right,
    const double* weights, int count, int left_step, int right_step, int weight_step,
    int width, int sequence, double* output) {
  return native_module_core::quaternionOperation(operation, left, right, weights, count, left_step,
    right_step, weight_step, width, sequence, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_linear_model(const double* input, const double* response, int rows, int columns,
    int intercept, double* output) {
  return native_module_core::linearModel(input, response, rows, columns, intercept != 0, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_linear_prediction(const double* input, int rows, int columns, int intercept,
    const double* model, int degrees, int interval, double alpha, double* output) {
  return native_module_core::linearPrediction(input, rows, columns, intercept != 0, model, degrees, interval, alpha, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_kmeans(const double* input, int rows, int columns, int k, const double* initial,
    const double* random, int start, int empty, int iterations, double* output) {
  return native_module_core::kmeans(input, rows, columns, k, initial, random, start, empty, iterations, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_partial_least_squares(const double* predictors, const double* response, int rows,
    int nx, int ny, int count, int intercept, double* output) {
  return native_module_core::partialLeastSquares(predictors, response, rows, nx, ny, count, intercept != 0, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_clustered_kmeans(const double* input, int rows, int k, double* sorted, double* endpoints) {
  return native_module_core::clusteredKmeans(input, rows, k, sorted, endpoints);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_margin(const double* num, const double* den, int numerator_count,
    int denominator_count, double period, double tolerance, double* out) {
  if(numerator_count < 1 || denominator_count < 1) return 0;
  return control_core::Margins::compute({num, num + numerator_count}, {den, den + denominator_count},
    period, tolerance, out);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_fit(const double* input, const double* output, int samples,
    int poles, int zeros, double duration, double* result) {
  return control_core::Identification::fit(input, output, nullptr, samples, poles, zeros, duration, false, false, result);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_interconnect(const double* first, const double* second,
    int n1, int n2, int inputs, int intermediate, int outputs, int mode, double factor, double* result) {
  return control_core::Interconnections::connect(first, second, n1, n2, inputs, intermediate, outputs, mode, factor, result);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_ss2tf(const double* a, const double* b, const double* c, int n, double d, double* out) {
  return control_core::Models::ss2tf(a, b, c, n, d, out);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_frequency(const double* num, const double* den, const double* frequencies,
    int numerator_count, int denominator_count, int count, double period, double* out) {
  return control_core::Models::frequency(num, den, frequencies, numerator_count, denominator_count, count, period, out);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_poles(const double* a, int n, double* out) {
  return control_core::Models::poles(a, n, out);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_state_subspace(const double* a, const double* channels, int n, int ports,
    int observe, int rank_only, double* out) {
  return control_core::Models::stateSubspace(a, channels, n, ports, observe, rank_only, out);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_dcgain(const double* a, const double* b, const double* c, const double* d,
    int n, int m, int p, int discrete, double* out) {
  return control_core::Models::dcgain(a, b, c, d, n, m, p, discrete, out);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_discretize(const double* a, const double* b, int states, int inputs,
    double dt, int foh, double* out) {
  return control_core::Models::discretize(a, b, states, inputs, dt, foh != 0, out);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_simulate(const double* system, const double* initial, const double* input,
    int states, int inputs, int outputs, int samples, double* out) {
  return control_core::Models::simulate(system, initial, input, states, inputs, outputs, samples, out);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_place(const double* a, const double* b, const double* coefficients, int n, int m, double* out) {
  return control_core::Design::place(a, b, coefficients, n, m, out);
}

EMSCRIPTEN_KEEPALIVE
int nm_control_lqr(const double* a, const double* b, const double* q, const double* r, const double* s,
    int n, int m, int discrete, double* out) {
  return control_core::Design::lqr(a, b, q, r, s, n, m, discrete != 0, out);
}

EMSCRIPTEN_KEEPALIVE
int nm_min_disks_distance_3d(const double* input, double* output) {
  return native_module_core::minDisksDistance3D(input, output);
}

EMSCRIPTEN_KEEPALIVE
int nm_roots(const double* coefficients_in, int coefficient_count,
    double* real_out, double* imag_out) {
  native_module_core::RootsResult result;
  std::vector<double> coefficients;
  int i;

  if(coefficients_in == nullptr || real_out == nullptr || imag_out == nullptr ||
      coefficient_count < 2) {
    return 0;
  }

  coefficients.resize(coefficient_count);
  for(i = 0; i < coefficient_count; ++i) {
    coefficients[i] = coefficients_in[i];
  }

  if(!native_module_core::roots(coefficients, &result)) {
    return 0;
  }

  for(i = 0; i < static_cast<int>(result.real.size()); ++i) {
    real_out[i] = result.real[i];
    imag_out[i] = result.imag[i];
  }

  return static_cast<int>(result.real.size());
}

EMSCRIPTEN_KEEPALIVE
int nm_cumtrapz(const double* y_in, int y_count, const double* x_in, int has_x,
    double* out) {
  std::vector<double> y_values;
  std::vector<double> x_values;
  std::vector<double> result;
  std::vector<double>* x_ptr = nullptr;
  int i;

  if(y_in == nullptr || out == nullptr || y_count < 0) {
    return 0;
  }

  y_values.resize(y_count);
  for(i = 0; i < y_count; ++i) {
    y_values[i] = y_in[i];
  }

  if(has_x) {
    if(x_in == nullptr) {
      return 0;
    }
    x_values.resize(y_count);
    x_ptr = &x_values;
    for(i = 0; i < y_count; ++i) {
      x_values[i] = x_in[i];
    }
  }

  if(!native_module_core::cumtrapz(y_values, x_ptr, &result)) {
    return 0;
  }
  for(i = 0; i < static_cast<int>(result.size()); ++i) {
    out[i] = result[i];
  }

  return static_cast<int>(result.size());
}

EMSCRIPTEN_KEEPALIVE
double nm_trapz(const double* y_in, int y_count, const double* x_in, int has_x) {
  std::vector<double> y_values;
  std::vector<double> x_values;
  std::vector<double>* x_ptr = nullptr;
  double result = 0.0;
  int i;

  if(y_in == nullptr || y_count < 2) {
    return 0.0;
  }

  y_values.resize(y_count);
  for(i = 0; i < y_count; ++i) {
    y_values[i] = y_in[i];
  }

  if(has_x) {
    if(x_in == nullptr) {
      return 0.0;
    }
    x_values.resize(y_count);
    x_ptr = &x_values;
    for(i = 0; i < y_count; ++i) {
      x_values[i] = x_in[i];
    }
  }

  if(!native_module_core::trapz(y_values, x_ptr, &result)) {
    return 0.0;
  }

  return result;
}

}
