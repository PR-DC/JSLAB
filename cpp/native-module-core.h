// JSLAB - native-module-core.h
// Author: Milos Petrasinovic <mpetrasinovic@prdc.rs>
// PR-DC, Republic of Serbia
// info@prdc.rs
// --------------------

#ifndef NATIVE_MODULE_CORE_H
#define NATIVE_MODULE_CORE_H

#include <algorithm>
#include <array>
#include <cmath>
#include <complex>
#include <limits>
#include <numeric>
#include <vector>

#include <Eigen/Dense>
#include <Eigen/Geometry>

namespace native_module_core {

using namespace Eigen;

/**
 * Computes a rational convergent by taking the nearest integer at each step.
 */
inline bool rational(double value, double tolerance, double* fraction) {
  if(!std::isfinite(value)) {
    fraction[0] = std::isnan(value) ? value : std::copysign(1.0, value);
    fraction[1] = std::isnan(value) ? 1.0 : 0.0;
    return true;
  }
  double previous_num = 0.0;
  double previous_den = 1.0;
  double num = 1.0;
  double den = 0.0;
  double quotient = value;
  for(int step = 0; step < 128; step++) {
    const double integer = std::round(quotient);
    const double next_num = integer * num + previous_num;
    const double next_den = integer * den + previous_den;
    if(!std::isfinite(next_num) || !std::isfinite(next_den) || next_den == 0.0) break;
    if(std::abs(next_num / next_den - value) <= tolerance) {
      const double sign = std::copysign(1.0, next_den);
      fraction[0] = next_num == 0.0 ? 0.0 : next_num * sign;
      fraction[1] = next_den * sign;
      return true;
    }
    const double remainder = quotient - integer;
    if(remainder == 0.0) break;
    previous_num = num;
    previous_den = den;
    num = next_num;
    den = next_den;
    quotient = 1.0 / remainder;
  }
  int exponent;
  double integer = std::frexp(value, &exponent);
  int shift = 0;
  while(integer != std::trunc(integer)) {
    integer *= 2.0;
    shift++;
  }
  if(shift - exponent > 1023) return false;
  fraction[0] = exponent >= shift ? std::ldexp(integer, exponent - shift) : integer;
  fraction[1] = exponent >= shift ? 1.0 : std::ldexp(1.0, shift - exponent);
  return true;
}

/**
 * Multiplies row-major pages, applying scalar expansion when needed.
 */
template<typename Value>
inline void matrixPageProduct(const Value* left, const Value* right, int rows,
    int shared, int columns, int scalar_side, Value* output) {
  using Matrix = Eigen::Matrix<Value, Eigen::Dynamic, Eigen::Dynamic, Eigen::RowMajor>;
  Eigen::Map<Matrix> result(output, rows, columns);
  if(scalar_side == 1) result = left[0] * Eigen::Map<const Matrix>(right, rows, columns);
  else if(scalar_side == 2) result = Eigen::Map<const Matrix>(left, rows, columns) * right[0];
  else result.noalias() = Eigen::Map<const Matrix>(left, rows, shared) *
    Eigen::Map<const Matrix>(right, shared, columns);
}

/** Interpolates within ascending data using the selected plotting positions. */
inline double sortedQuantile(const std::vector<double>& values, double p, int method = 0) {
  if(values.empty()) return std::numeric_limits<double>::quiet_NaN();
  const double n = static_cast<double>(values.size());
  const double position = method == 1 ? (n - 1.0) * p : (method == 2 ? (n + 1.0) * p - 1.0 : n * p - 0.5);
  const double index = std::clamp(position, 0.0, n - 1.0);
  const auto lower = static_cast<std::size_t>(index);
  const double fraction = index - lower;
  return fraction == 0.0 || values[lower] == values[lower + 1] ? values[lower] :
    (1.0 - fraction) * values[lower] + fraction * values[lower + 1];
}

/** Computes quantiles after omitting NaN observations. */
inline void quantiles(const double* input, int length, const double* probabilities, int count,
    int method, double* output) {
  std::vector<double> values;
  values.reserve(length);
  for(int i = 0; i < length; ++i) {
    if(!std::isnan(input[i])) values.push_back(input[i]);
  }
  std::sort(values.begin(), values.end());
  for(int i = 0; i < count; ++i) output[i] = sortedQuantile(values, probabilities[i], method);
}

/**
 * Computes a scalar descriptive statistic or a standardized vector.
 * Operations follow the workspace ordering: geometric mean, harmonic mean,
 * interquartile range, z-score, skewness, and kurtosis.
 */
inline bool descriptive(const double* input, int length, int operation,
    int flag, bool omit_nan, double* output) {
  const double nan = std::numeric_limits<double>::quiet_NaN();
  if(length < 0 || operation < 0 || operation > 5) return false;
  const int output_length = operation == 3 ? length + 2 : (operation == 2 ? 3 : 1);
  std::fill(output, output + output_length, nan);
  std::vector<double> values;
  values.reserve(length);
  double scale = 0.0;
  for(int index = 0; index < length; index++) {
    const double value = input[index];
    if(std::isnan(value)) {
      if(!omit_nan) return true;
      continue;
    }
    scale = std::max(scale, std::abs(value));
    values.push_back(value);
  }
  const double count = static_cast<double>(values.size());
  if(values.empty()) return true;

  if(operation == 0 || operation == 1) {
    const bool geometric = operation == 0;
    if(values.size() == 1) {
      if(!geometric || values[0] >= 0.0) output[0] = values[0];
      return true;
    }
    double sum = 0.0;
    if(geometric) {
      for(double value : values) sum += std::log(value) / count;
      output[0] = std::exp(sum);
    } else {
      double smallest = std::numeric_limits<double>::infinity();
      for(double value : values) {
        smallest = std::min(smallest, std::abs(value));
      }
      if(smallest == 0.0 || std::isinf(smallest)) {
        output[0] = std::isinf(smallest) && std::all_of(values.begin(), values.end(),
          [](double value) { return value < 0.0; }) ? -smallest : smallest;
        return true;
      }
      double correction = 0.0;
      for(double value : values) {
        const double term = smallest / value;
        const double next = sum + term;
        correction += std::abs(sum) >= std::abs(term) ? (sum - next) + term : (term - next) + sum;
        sum = next;
      }
      output[0] = smallest / ((sum + correction) / count);
    }
    return true;
  }
  if(operation == 2) {
    std::sort(values.begin(), values.end());
    output[1] = sortedQuantile(values, 0.25);
    output[2] = sortedQuantile(values, 0.75);
    output[0] = output[2] - output[1];
    return true;
  }
  if(!std::isfinite(scale)) return true;
  if(scale == 0.0) scale = 1.0;
  const double origin = values.front();
  const auto normalizedOffset = [&](double value) {
    const double difference = value - origin;
    return std::isfinite(difference) ? difference / scale : value / scale - origin / scale;
  };
  double mean = 0.0;
  int observed = 0;
  for(double value : values) mean += (normalizedOffset(value) - mean) / ++observed;
  double second = 0.0, third = 0.0, fourth = 0.0;
  for(double value : values) {
    const double centered = normalizedOffset(value) - mean;
    const double squared = centered * centered;
    second += squared;
    if(operation == 4) third += squared * centered;
    if(operation == 5) fourth += squared * squared;
  }
  if(operation == 3) {
    const double deviation = std::sqrt(second / std::max(1.0, count - (flag == 0 ? 1.0 : 0.0)));
    output[0] = std::fma(mean, scale, origin);
    output[1] = deviation * scale;
    for(int index = 0; index < length; index++) {
      output[index + 2] = std::isnan(input[index]) ? nan :
        (deviation == 0.0 ? 0.0 : (normalizedOffset(input[index]) - mean) / deviation);
    }
  } else if(second != 0.0 && operation == 4 && (flag || count >= 3.0)) {
    const double skewness = (third / second) * std::sqrt(count / second);
    output[0] = flag ? skewness : std::sqrt(count * (count - 1.0)) / (count - 2.0) * skewness;
  } else if(second != 0.0 && operation == 5 && (flag || count >= 4.0)) {
    const double kurtosis = (fourth / second) * (count / second);
    output[0] = flag ? kurtosis : 3.0 + (count - 1.0) /
      ((count - 2.0) * (count - 3.0)) * ((count + 1.0) * (kurtosis - 3.0) + 6.0);
  }
  return true;
}

inline double studentTail(double statistic, double degrees);

/**
 * Computes covariance or Pearson correlation of the data columns.
 * Missing data modes are include, remove incomplete rows, or use available pairs.
 */
template<typename Scalar>
inline int columnAssociation(const double* input, const double* imaginary, int rows, int columns,
    bool correlation, int flag, int missing, double alpha, double* output) {
  if(rows < 0 || columns < 1 || missing < 0 || missing > 2) return 0;
  const double nan = std::numeric_limits<double>::quiet_NaN();
  const bool details = correlation && alpha > 0.0;
  const auto plane = static_cast<std::size_t>(columns) * columns;
  constexpr bool complex = NumTraits<Scalar>::IsComplex;
  const auto read = [&](int column, int row) -> Scalar {
    const auto index = static_cast<std::size_t>(column) * rows + row;
    if constexpr(complex) return Scalar(input[index], imaginary[index]);
    else return input[index];
  };
  const auto scale = [](Scalar value) {
    return std::max(std::abs(numext::real(value)), std::abs(numext::imag(value)));
  };
  double normal_critical = 0.0;
  if(details) {
    double lower = 0.0, upper = 40.0;
    for(int step = 0; step < 64; ++step) {
      const double middle = lower + (upper - lower) / 2.0;
      if(std::erfc(middle / std::sqrt(2.0)) > alpha) lower = middle;
      else upper = middle;
    }
    normal_critical = lower + (upper - lower) / 2.0;
  }
  std::vector<bool> keep(rows, true);
  if(missing == 1) {
    for(int row = 0; row < rows; row++) {
      for(int column = 0; column < columns; column++) {
        if(numext::isnan(read(column, row))) keep[row] = false;
      }
    }
  }
  for(int left = 0; left < columns; left++) {
    for(int right = left; right < columns; right++) {
      int count = 0;
      double scale_a = 0.0, scale_b = 0.0;
      bool invalid = false;
      for(int row = 0; row < rows; row++) {
        if(!keep[row]) continue;
        const Scalar a = read(left, row), b = read(right, row);
        if(missing == 2 && (numext::isnan(a) || numext::isnan(b))) continue;
        if(!numext::isfinite(a) || !numext::isfinite(b)) { invalid = true; break; }
        count++;
        scale_a = std::max(scale_a, scale(a));
        scale_b = std::max(scale_b, scale(b));
      }
      Scalar result = nan;
      if(count && !invalid) {
        if(scale_a == 0.0) scale_a = 1.0;
        if(scale_b == 0.0) scale_b = 1.0;
        Scalar mean_a = 0.0, mean_b = 0.0;
        auto include = [&](int row) {
          return keep[row] && (missing != 2 ||
            (!numext::isnan(read(left, row)) && !numext::isnan(read(right, row))));
        };
        int observed = 0;
        for(int row = 0; row < rows; row++) {
          if(!include(row)) continue;
          observed++;
          mean_a += (read(left, row) / scale_a - mean_a) / static_cast<double>(observed);
          mean_b += (read(right, row) / scale_b - mean_b) / static_cast<double>(observed);
        }
        double xx = 0.0, yy = 0.0;
        Scalar xy = 0.0;
        for(int row = 0; row < rows; row++) {
          if(!include(row)) continue;
          const Scalar x = read(left, row) / scale_a - mean_a;
          const Scalar y = read(right, row) / scale_b - mean_b;
          xx += numext::abs2(x);
          yy += numext::abs2(y);
          xy += numext::conj(x) * y;
        }
        if(correlation) {
          if(xx > 0.0 && yy > 0.0) {
            result = left == right ? Scalar(1.0) : xy / std::sqrt(xx * yy);
            const double magnitude = std::abs(result);
            if(magnitude > 1.0) result /= magnitude;
          }
        } else {
          result = (xy / std::max(1.0, count - (flag == 0 ? 1.0 : 0.0))) * scale_a * scale_b;
        }
      }
      const auto write = [&](std::size_t offset, double value) {
        output[offset + static_cast<std::size_t>(left) * columns + right] = value;
        output[offset + static_cast<std::size_t>(right) * columns + left] = value;
      };
      const double real = numext::real(result);
      write(0, real);
      if constexpr(complex) {
        const double imag = left == right ? 0.0 : numext::imag(result);
        if(details && imag != 0.0) return -1;
        const auto offset = (details ? 4 : 1) * plane;
        output[offset + static_cast<std::size_t>(left) * columns + right] = imag;
        output[offset + static_cast<std::size_t>(right) * columns + left] = -imag;
      }
      if(details) {
        double p = nan, lower = nan, upper = nan;
        if(left == right) {
          p = lower = upper = 1.0;
        } else if(std::isfinite(real)) {
          const double magnitude = std::abs(real);
          if(count > 2) {
            const double t = magnitude == 1.0 ? std::numeric_limits<double>::infinity() :
              magnitude * std::sqrt((count - 2.0) / ((1.0 - magnitude) * (1.0 + magnitude)));
            p = studentTail(t, count - 2);
          }
          if(count > 3) {
            const double center = std::atanh(real);
            const double radius = normal_critical / std::sqrt(count - 3.0);
            lower = std::tanh(center - radius);
            upper = std::tanh(center + radius);
          }
        }
        write(plane, p);
        write(2 * plane, lower);
        write(3 * plane, upper);
      }
    }
  }
  return 1;
}

/**
 * Fits finite residuals with a damped QR step and projected box constraints.
 * The callback returns one for a valid residual, zero outside its domain,
 * or a negative value to abort after a caller-side error.
 */
inline int leastSquares(int (*evaluate)(const double*, double*, double*), const double* initial,
    const double* lower, const double* upper, const double* initial_residual,
    const double* initial_jacobian, int parameters, int samples, const double* options,
    const double* differences, const double* typical, double* output) {
  if(parameters < 1 || samples < 1 || !evaluate) return -1;
  const int max_iterations = static_cast<int>(options[0]);
  const int max_evaluations = static_cast<int>(options[1]);
  const double function_tolerance = options[2], step_tolerance = options[3], optimality_tolerance = options[4];
  const bool central = options[5] != 0;
  const Map<const VectorXd> lb(lower, parameters), ub(upper, parameters);
  VectorXd x = Map<const VectorXd>(initial, parameters);
  VectorXd residual = Map<const VectorXd>(initial_residual, samples);
  double norm = residual.stableNorm();
  double damping = 1e-3;
  double optimality = std::numeric_limits<double>::quiet_NaN();
  int evaluations = 1, iterations = 0, status = 0;
  auto sample = [&](const VectorXd& point, VectorXd& target, double* derivatives = nullptr) {
    if(evaluations >= max_evaluations) return -2;
    ++evaluations;
    return evaluate(point.data(), target.data(), derivatives);
  };
  const bool analytic = initial_jacobian != nullptr;
  const auto active = [&](int column, double gradient) {
    return lb[column] == ub[column] ||
      (x[column] == lb[column] && gradient >= 0.0) ||
      (x[column] == ub[column] && gradient <= 0.0);
  };
  MatrixXd jacobian(samples, parameters);
  MatrixXd trial_jacobian;
  if(analytic) {
    jacobian = Map<const MatrixXd>(initial_jacobian, samples, parameters);
    trial_jacobian.resize(samples, parameters);
  }
  VectorXd forward(samples), backward(samples), shifted(parameters);
  while(iterations < max_iterations && evaluations < max_evaluations) {
    bool usable = true;
    for(int column = 0; !analytic && column < parameters; ++column) {
      const double center = x[column];
      if(lb[column] == ub[column]) {
        jacobian.col(column).setZero();
        continue;
      }
      const double h = differences[column] * std::max(std::abs(center), typical[column]);
      const double high = std::min(std::max(center + h, std::nextafter(center, ub[column])), ub[column]);
      const double low = std::max(std::min(center - h, std::nextafter(center, lb[column])), lb[column]);
      const bool usable_high = std::isfinite(high) && high != center;
      const bool usable_low = std::isfinite(low) && low != center;
      int up = 0, down = 0;
      shifted = x;
      const bool prefer_high = center >= 0.0 || !usable_low;
      if(usable_high && (central || prefer_high)) {
        shifted[column] = high;
        up = sample(shifted, forward);
      }
      if(usable_low && up >= 0 && (central || up == 0)) {
        shifted[column] = low;
        down = sample(shifted, backward);
      }
      if(!central && up == 0 && down == 0 && usable_high && !prefer_high) {
        shifted[column] = high;
        up = sample(shifted, forward);
      }
      if(up < 0 || down < 0) {
        status = up == -1 || down == -1 ? -1 : 0;
        usable = false;
        break;
      }
      if(up && down) {
        const double above = high - center, below = center - low;
        const double weight = below / (above + below);
        jacobian.col(column) = weight * ((forward - residual) / above) +
          (1.0 - weight) * ((residual - backward) / below);
      }
      else if(up) jacobian.col(column) = (forward - residual) / (high - center);
      else if(down) jacobian.col(column) = (residual - backward) / (center - low);
      else {
        status = -2;
        usable = false;
        break;
      }
    }
    if(!usable || !jacobian.allFinite()) break;

    VectorXd scales(parameters);
    for(int column = 0; column < parameters; ++column) {
      scales[column] = std::max(jacobian.col(column).stableNorm(), 1e-15);
    }
    if(!scales.allFinite()) { status = -2; break; }
    const MatrixXd scaled = jacobian * scales.cwiseInverse().asDiagonal();
    const VectorXd gradient = scaled.transpose() * residual;
    if(!gradient.allFinite()) { status = -2; break; }
    std::vector<int> free_columns;
    optimality = 0.0;
    for(int column = 0; column < parameters; ++column) {
      if(active(column, gradient[column])) continue;
      free_columns.push_back(column);
      optimality = std::max(optimality, std::abs(gradient[column]));
    }
    if(free_columns.empty() || optimality <= optimality_tolerance * std::max(1.0, norm)) {
      status = 1;
      break;
    }

    const int free_count = static_cast<int>(free_columns.size());
    MatrixXd augmented = MatrixXd::Zero(samples + free_count, free_count);
    for(int index = 0; index < free_count; ++index) {
      augmented.col(index).head(samples) = scaled.col(free_columns[index]);
    }
    VectorXd target = VectorXd::Zero(samples + free_count);
    target.head(samples) = -residual;
    bool accepted = false;
    ++iterations;
    for(int trial = 0; trial < 24 && evaluations < max_evaluations; ++trial) {
      augmented.bottomRows(free_count).diagonal().setConstant(std::sqrt(damping));
      const VectorXd step = augmented.colPivHouseholderQr().solve(target);
      if(!step.allFinite()) { status = -2; break; }
      VectorXd candidate = x;
      for(int index = 0; index < free_count; ++index) {
        const int column = free_columns[index];
        candidate[column] = std::clamp(x[column] + step[index] / scales[column], lb[column], ub[column]);
      }
      const double change = (candidate - x).lpNorm<Infinity>();
      if(!candidate.allFinite() || change == 0.0) {
        damping *= 10.0;
        continue;
      }
      const int valid = sample(candidate, forward, analytic ? trial_jacobian.data() : nullptr);
      if(valid < 0) { status = valid == -1 ? -1 : 0; break; }
      const double next_norm = valid ? forward.stableNorm() : std::numeric_limits<double>::infinity();
      if(next_norm < norm) {
        const double previous_norm = norm;
        x.swap(candidate);
        residual.swap(forward);
        if(analytic) jacobian.swap(trial_jacobian);
        norm = next_norm;
        accepted = true;
        damping = std::max(1e-12, damping * 0.25);
        if(change <= step_tolerance * (1.0 + x.lpNorm<Infinity>())) status = 2;
        else if(previous_norm - norm <= function_tolerance * previous_norm) status = 3;
        break;
      }
      damping *= 10.0;
    }
    if(status != 0) break;
    if(!accepted) {
      if(evaluations < max_evaluations) status = -2;
      break;
    }
  }
  if(analytic) {
    optimality = 0.0;
    for(int column = 0; column < parameters; ++column) {
      const auto entries = jacobian.col(column);
      const double scale = std::max(entries.stableNorm(), 1e-15);
      const double gradient = (entries / scale).dot(residual);
      if(!std::isfinite(gradient)) { optimality = std::numeric_limits<double>::quiet_NaN(); break; }
      if(!active(column, gradient)) optimality = std::max(optimality, std::abs(gradient));
    }
  }
  Map<VectorXd>(output, parameters) = x;
  Map<VectorXd>(output + parameters, samples) = residual;
  double* summary = output + parameters + samples;
  summary[0] = norm * norm;
  summary[1] = iterations;
  summary[2] = evaluations;
  summary[3] = optimality;
  if(analytic) Map<MatrixXd>(summary + 4, samples, parameters) = jacobian;
  return status;
}

/**
 * Calculates observation distances in either condensed or rectangular order.
 */
inline bool pairwiseDistances(const double* left, const double* right, int left_rows,
    int right_rows, int columns, int metric, double power, const double* parameter,
    bool condensed, double* output) {
  if(left_rows < 0 || right_rows < 0 || columns < 0 || metric < 0 || metric > 11 ||
      (condensed && left_rows != right_rows)) return false;
  const double nan = std::numeric_limits<double>::quiet_NaN();
  LLT<MatrixXd> covariance;
  if(metric == 10) {
    if(columns == 0) return false;
    const Map<const Matrix<double, Dynamic, Dynamic, RowMajor>> matrix(parameter, columns, columns);
    if(!matrix.allFinite() || !matrix.isApprox(matrix.transpose(), 1e-12)) return false;
    covariance.compute(matrix);
    if(covariance.info() != Success) return false;
  }
  std::vector<double> left_ranks, right_ranks;
  if(metric == 11 && columns == 0) metric = 5;
  if(metric == 11) {
    std::vector<int> order(columns);
    const auto rankRows = [&](const double* input, int rows, std::vector<double>& output_ranks) {
      output_ranks.resize(static_cast<std::size_t>(rows) * columns, nan);
      for(int row = 0; row < rows; ++row) {
        const auto offset = static_cast<std::size_t>(row) * columns;
        const double* values = input + offset;
        if(!std::all_of(values, values + columns, [](double value) { return std::isfinite(value); })) continue;
        for(int index = 0; index < columns; ++index) order[index] = index;
        std::sort(order.begin(), order.end(), [&](int a, int b) { return values[a] < values[b]; });
        for(int begin = 0; begin < columns;) {
          int end = begin + 1;
          while(end < columns && values[order[end]] == values[order[begin]]) ++end;
          const double rank = (begin + 1.0 + end) / 2.0;
          for(int index = begin; index < end; ++index) output_ranks[offset + order[index]] = rank;
          begin = end;
        }
      }
    };
    rankRows(left, left_rows, left_ranks);
    if(!condensed) rankRows(right, right_rows, right_ranks);
    left = left_ranks.data();
    right = condensed ? left : right_ranks.data();
    metric = 5;
  }
  auto distance = [&](const double* a, const double* b) {
    if(metric == 9) {
      double norm = 0.0;
      for(int k = 0; k < columns; ++k) {
        if(!std::isfinite(a[k]) || !std::isfinite(b[k]) || std::isnan(parameter[k])) return nan;
        if(a[k] == b[k]) continue;
        const double diff = a[k] - b[k];
        const double scaled = std::isfinite(diff) ? diff / parameter[k] : a[k] / parameter[k] - b[k] / parameter[k];
        norm = std::hypot(norm, scaled);
      }
      return norm;
    }
    if(metric == 10) {
      const Map<const VectorXd> x(a, columns), y(b, columns);
      if(!x.allFinite() || !y.allFinite()) return nan;
      const VectorXd whitened = covariance.matrixL().solve(x - y);
      return whitened.stableNorm();
    }
    double largest = 0.0, sum = 0.0, mean_a = 0.0, mean_b = 0.0, scale_a = 0.0, scale_b = 0.0;
    int unequal = 0, nonzero = 0;
    for(int k = 0; k < columns; ++k) {
      if(!std::isfinite(a[k]) || !std::isfinite(b[k])) return nan;
      const double difference = std::abs(a[k] - b[k]);
      largest = std::max(largest, difference);
      if(metric == 2) sum += difference;
      if(metric == 4 || metric == 5) {
        scale_a = std::max(scale_a, std::abs(a[k]));
        scale_b = std::max(scale_b, std::abs(b[k]));
      }
      if(a[k] != b[k]) ++unequal;
      if(a[k] != 0.0 || b[k] != 0.0) ++nonzero;
    }
    if(metric == 2) return sum;
    if(metric == 3 || (metric == 8 && std::isinf(power))) return largest;
    if(metric == 6) return columns ? static_cast<double>(unequal) / columns : nan;
    if(metric == 7) return nonzero ? static_cast<double>(unequal) / nonzero : nan;
    if(metric == 4 || metric == 5) {
      if(metric == 5 && columns) {
        scale_a = scale_a == 0.0 ? 1.0 : scale_a;
        scale_b = scale_b == 0.0 ? 1.0 : scale_b;
        for(int k = 0; k < columns; ++k) {
          mean_a += (a[k] / scale_a - mean_a) / (k + 1);
          mean_b += (b[k] / scale_b - mean_b) / (k + 1);
        }
      }
      if(scale_a == 0.0 || scale_b == 0.0) return nan;
      double aa = 0.0, bb = 0.0, ab = 0.0;
      for(int k = 0; k < columns; ++k) {
        const double x = a[k] / scale_a - mean_a, y = b[k] / scale_b - mean_b;
        aa += x * x;
        bb += y * y;
        ab += x * y;
      }
      return (aa == 0.0 || bb == 0.0) ? nan :
        1.0 - std::clamp((ab / std::sqrt(aa)) / std::sqrt(bb), -1.0, 1.0);
    }
    if(largest == 0.0 || !std::isfinite(largest)) return largest;
    const double p = metric == 8 ? power : 2.0;
    for(int k = 0; k < columns; ++k) {
      const double scaled = (a[k] - b[k]) / largest;
      sum += p == 2.0 ? scaled * scaled : std::pow(std::abs(scaled), p);
    }
    return metric == 1 ? (sum * largest) * largest :
      (p == 2.0 ? std::sqrt(sum) : std::pow(sum, 1.0 / p)) * largest;
  };
  for(int row = 0; row < left_rows; ++row) {
    for(int other = condensed ? row + 1 : 0; other < right_rows; ++other) {
      *output++ = distance(left + static_cast<std::size_t>(row) * columns,
        right + static_cast<std::size_t>(other) * columns);
    }
  }
  return true;
}

/**
 * Calculates weighted principal components by SVD or symmetric covariance eigendecomposition.
 */
inline int principalComponents(const double* input, const double* observation_weights, const double* variable_weights,
    int rows, int columns, int count, int degrees, bool centered, bool eigen, bool pairwise, bool variance, double* output) {
  if(rows < 1 || columns < 1 || count < 1 || count > columns || degrees < 1) return 0;
  using RowMatrix = Matrix<double, Dynamic, Dynamic, RowMajor>;
  const Map<const RowMatrix> raw(input, rows, columns);
  const Map<const VectorXd> weight_input(observation_weights, rows);
  const double maximum_weight = weight_input.maxCoeff();
  const VectorXd weights = weight_input / maximum_weight;
  double factor = 0.0;
  std::vector<int> complete;
  for(int row = 0; row < rows; ++row) {
    if(raw.row(row).allFinite()) complete.push_back(row);
    for(int column = 0; column < columns; ++column) {
      const double value = raw(row, column);
      if(std::isfinite(value)) factor = std::max(factor, std::abs(value));
    }
  }
  if(factor == 0.0) factor = 1.0;
  const MatrixXd normalized = raw / factor;
  RowVectorXd means = RowVectorXd::Zero(columns);
  RowVectorXd scales(columns);
  for(int column = 0; column < columns; ++column) {
    scales[column] = std::sqrt(variable_weights[column]);
    if(!centered && !variance) continue;
    double sum = 0.0, mean = 0.0, squared = 0.0, weight_pairs = 0.0;
    for(int row = 0; row < rows; ++row) {
      const double value = normalized(row, column);
      if(!std::isfinite(value) || weights[row] == 0.0) continue;
      weight_pairs += weights[row] * sum;
      sum += weights[row];
      const double delta = value - mean;
      mean += weights[row] / sum * delta;
      squared += weights[row] * delta * (value - mean);
    }
    if(sum == 0.0) return 0;
    if(centered) means[column] = mean;
    if(variance) {
      // The unbiased reliability-weight variance divides by sum(w) - sum(w^2) / sum(w).
      const double divisor = 2.0 * (weight_pairs / sum);
      if(divisor <= 0.0 || squared <= 0.0) return -3;
      scales[column] = 1.0 / std::sqrt(squared / divisor);
    }
  }
  MatrixXd samples(complete.size(), columns);
  VectorXd sample_weights(complete.size());
  for(std::size_t index = 0; index < complete.size(); ++index) {
    const int row = complete[index];
    samples.row(index) = (normalized.row(row) - means).cwiseProduct(scales);
    sample_weights[index] = weights[row];
  }
  MatrixXd basis;
  VectorXd eigenvalues;
  if(eigen) {
    MatrixXd covariance(columns, columns);
    if(pairwise) {
      for(int left = 0; left < columns; ++left) {
        for(int right = left; right < columns; ++right) {
          double product = 0.0;
          int observations = 0;
          for(int row = 0; row < rows; ++row) {
            const double a = normalized(row, left), b = normalized(row, right);
            if(!std::isfinite(a) || !std::isfinite(b) || weights[row] == 0.0) continue;
            observations++;
            product += weights[row] * (a - means[left]) * (b - means[right]);
          }
          const int pair_degrees = observations - (centered ? 1 : 0);
          if(pair_degrees < 1) return -1;
          const double value = (product / pair_degrees) * scales[left] * scales[right];
          covariance(left, right) = covariance(right, left) = value;
        }
      }
    } else {
      if(sample_weights.size() == 0 || sample_weights.sum() == 0.0) return 0;
      const MatrixXd weighted = sample_weights.cwiseSqrt().asDiagonal() * samples;
      covariance = (weighted.transpose() * weighted) / degrees;
    }
    if(!covariance.allFinite()) return 0;
    SelfAdjointEigenSolver<MatrixXd> solver(covariance);
    if(solver.info() != Success) return 0;
    eigenvalues = solver.eigenvalues().reverse();
    const double tolerance = std::max(rows, columns) * std::numeric_limits<double>::epsilon() *
      eigenvalues.cwiseAbs().maxCoeff();
    if(eigenvalues[columns - 1] < -tolerance) return -2;
    eigenvalues = eigenvalues.cwiseMax(0.0);
    basis = solver.eigenvectors().rowwise().reverse();
  } else {
    if(sample_weights.size() == 0 || sample_weights.sum() == 0.0) return 0;
    const VectorXd row_scale = sample_weights.cwiseSqrt();
    const MatrixXd weighted = row_scale.asDiagonal() * samples;
    const auto mode = count > std::min(weighted.rows(), weighted.cols()) ? ComputeFullV : ComputeThinV;
    JacobiSVD<MatrixXd> svd(weighted, mode);
    if(svd.info() != Success) return 0;
    basis = svd.matrixV();
    eigenvalues = VectorXd::Zero(columns);
    eigenvalues.head(svd.singularValues().size()) = svd.singularValues().array().square() / degrees;
  }
  const int available = std::min(columns, degrees);
  eigenvalues.tail(columns - available).setZero();
  MatrixXd coefficients = scales.cwiseInverse().asDiagonal() * basis.leftCols(count);
  const double score_factor = variance ? 1.0 : factor;
  coefficients *= factor / score_factor;
  for(int component = 0; component < count; ++component) {
    Index largest;
    coefficients.col(component).cwiseAbs().maxCoeff(&largest);
    if(coefficients(largest, component) < 0.0) {
      coefficients.col(component) *= -1.0;
      basis.col(component) *= -1.0;
    }
  }
  MatrixXd scores = samples * basis.leftCols(count);
  if(count > available) scores.rightCols(count - available).setZero();
  const double total = eigenvalues.sum();
  const double tolerance = std::numeric_limits<double>::epsilon() * std::max(rows, columns);
  const double rank_tolerance = eigenvalues[0] * tolerance * (eigen ? 1.0 : tolerance);
  const double weight_scale = std::sqrt(maximum_weight);
  VectorXd tsquared = VectorXd::Zero(complete.size());
  // Hotelling's statistic uses the full effective rank even when fewer coefficients were requested.
  for(Index component = 0; component < available && eigenvalues[component] > rank_tolerance; ++component) {
    const VectorXd scaled_score = (samples * (basis.col(component) / std::sqrt(eigenvalues[component]))) / weight_scale;
    tsquared.array() += scaled_score.array().square();
  }
  Map<RowMatrix>(output, columns, count) = coefficients;
  output += static_cast<std::size_t>(columns) * count;
  Map<RowMatrix> score_output(output, rows, count);
  score_output.setConstant(std::numeric_limits<double>::quiet_NaN());
  for(std::size_t index = 0; index < complete.size(); ++index) {
    score_output.row(complete[index]) = scores.row(index) * score_factor;
  }
  output += static_cast<std::size_t>(rows) * count;
  for(int k = 0; k < count; ++k) {
    const double deviation = (std::sqrt(eigenvalues[k]) * weight_scale) * score_factor;
    output[k] = deviation * deviation;
    output[count + k] = total != 0.0 ? 100.0 * (eigenvalues[k] / total) :
      std::numeric_limits<double>::quiet_NaN();
  }
  output += 2 * count;
  Map<RowVectorXd>(output, columns) = means * factor;
  Map<VectorXd> tsquared_output(output + columns, rows);
  tsquared_output.setConstant(std::numeric_limits<double>::quiet_NaN());
  for(std::size_t index = 0; index < complete.size(); ++index) tsquared_output[complete[index]] = tsquared[index];
  return 1;
}

/**
 * Runs quaternion algebra and rotations on rows with scalar-first components.
 * A zero stride broadcasts its corresponding row.
 */
inline bool quaternionOperation(int operation, const double* left, const double* right,
    const double* weights, int count, int left_step, int right_step, int weight_step,
    int width, int sequence, double* output) {
  using Rotation = Matrix<double, 3, 3, RowMajor>;
  const int first = sequence / 9, second = (sequence / 3) % 3, third = sequence % 3;
  const double pi = std::acos(-1.0);
  const auto quaternion = [](const double* values) {
    return Quaterniond(values[0], values[1], values[2], values[3]);
  };
  const auto store = [](const Quaterniond& q, double* values) {
    values[0] = q.w();
    Map<Vector3d>(values + 1) = q.vec();
  };
  const auto unit = [](Quaterniond& q) {
    const double scale = q.coeffs().cwiseAbs().maxCoeff();
    if(scale == 0.0) return false;
    q.coeffs() /= scale;
    q.normalize();
    return true;
  };
  for(int index = 0; index < count; index++) {
    const auto* a = left + static_cast<std::size_t>(index) * left_step;
    const auto* b = right + static_cast<std::size_t>(index) * right_step;
    auto* result = output + static_cast<std::size_t>(index) * width;
    if(operation == 8) {
      const Quaterniond q = AngleAxisd(a[0], Vector3d::Unit(first)) *
        AngleAxisd(a[1], Vector3d::Unit(second)) * AngleAxisd(a[2], Vector3d::Unit(third));
      store(q, result);
      continue;
    }
    if(operation == 10) {
      const Map<const Rotation> matrix(a);
      if((matrix.transpose() * matrix - Matrix3d::Identity()).cwiseAbs().maxCoeff() > 1e-6 ||
          std::abs(matrix.determinant() - 1.0) > 1e-6) return false;
      Quaterniond q(matrix);
      q.normalize();
      if(q.w() < 0) q.coeffs() *= -1.0;
      store(q, result);
      continue;
    }
    if(operation == 12 || operation == 13) {
      const Map<const Vector3d> axis(a);
      const double scale = axis.cwiseAbs().maxCoeff();
      if(scale == 0.0) {
        if(operation == 12 && a[3] != 0.0) return false;
        store(Quaterniond::Identity(), result);
      } else {
        const Vector3d direction = axis / scale;
        const double angle = operation == 12 ? a[3] : direction.norm() * scale;
        if(!std::isfinite(angle)) return false;
        store(Quaterniond(AngleAxisd(angle, direction.normalized())), result);
      }
      continue;
    }
    Quaterniond q = quaternion(a);
    if(operation == 0) {
      store(q.conjugate(), result);
      continue;
    }
    if(operation == 1) {
      result[0] = q.coeffs().stableNorm();
      continue;
    }
    if(operation == 3) {
      const double scale = q.coeffs().cwiseAbs().maxCoeff();
      if(scale == 0.0) return false;
      q.coeffs() /= scale;
      q = q.inverse();
      q.coeffs() /= scale;
      store(q, result);
      continue;
    }
    if(operation == 4) {
      store(q * quaternion(b), result);
      continue;
    }
    if(operation == 14 || operation == 15) {
      if(operation == 14) q.coeffs() -= quaternion(b).coeffs();
      else q.coeffs() *= -1.0;
      store(q, result);
      continue;
    }
    if(operation == 16) {
      auto divisor = quaternion(b);
      const double scale = divisor.coeffs().cwiseAbs().maxCoeff();
      if(scale == 0.0) return false;
      divisor.coeffs() /= scale;
      q = q * divisor.inverse();
      q.coeffs() /= scale;
      store(q, result);
      continue;
    }
    if(operation >= 17 && operation <= 19) {
      if(operation == 19 && weights[static_cast<std::size_t>(index) * weight_step] == 0.0) {
        store(Quaterniond::Identity(), result);
        continue;
      }
      if(operation != 17) {
        const double length = q.coeffs().stableNorm();
        const double imaginary = q.vec().stableNorm();
        Vector3d direction = Vector3d::UnitX();
        if(imaginary != 0.0) direction = q.vec() / imaginary;
        q.vec() = direction * std::atan2(imaginary, q.w());
        q.w() = std::log(length);
        if(operation == 19) {
          const double exponent = weights[static_cast<std::size_t>(index) * weight_step];
          if(length == 0.0) {
            if(exponent < 0.0) return false;
            store(Quaterniond(0.0, 0.0, 0.0, 0.0), result);
            continue;
          }
          q.coeffs() *= exponent;
        }
      }
      if(operation != 18) {
        const double angle = q.vec().stableNorm(), magnitude = std::exp(q.w());
        q.w() = magnitude * std::cos(angle);
        if(angle != 0.0) q.vec() = (q.vec() / angle) * (magnitude * std::sin(angle));
      }
      store(q, result);
      continue;
    }
    if(operation == 22) {
      const double first_angle = 2.0 * pi * a[1], second_angle = 2.0 * pi * a[2];
      const double first_scale = std::sqrt(1.0 - a[0]), second_scale = std::sqrt(a[0]);
      store(Quaterniond(second_scale * std::cos(second_angle), first_scale * std::sin(first_angle),
        first_scale * std::cos(first_angle), second_scale * std::sin(second_angle)), result);
      continue;
    }
    if(!unit(q)) return false;
    switch(operation) {
    case 2:
      store(q, result);
      break;
    case 5:
    case 6: {
      const Map<const Vector3d> point(b);
      Map<Vector3d> rotated(result);
      rotated = (operation == 5 ? q : q.conjugate()) * point;
      break;
    }
    case 7: {
      auto other = quaternion(b);
      if(!unit(other)) return false;
      auto interpolated = q.slerp(weights[static_cast<std::size_t>(index) * weight_step], other);
      interpolated.normalize();
      store(interpolated, result);
      break;
    }
    case 9: {
      const Matrix3d matrix = q.toRotationMatrix();
      Vector3d angles = matrix.eulerAngles(first, second, third);
      const bool repeated = first == third;
      if((repeated && angles[1] < 0.0) || (!repeated && std::abs(angles[1]) > pi / 2)) {
        angles[0] = std::remainder(angles[0] + pi, 2 * pi);
        angles[1] = repeated ? -angles[1] : std::remainder(pi - angles[1], 2 * pi);
        angles[2] = std::remainder(angles[2] + pi, 2 * pi);
      }
      const double unique = repeated ? std::sin(angles[1]) : std::cos(angles[1]);
      if(std::abs(unique) < 32 * std::numeric_limits<double>::epsilon()) {
        const Matrix3d remaining = matrix * AngleAxisd(-angles[1], Vector3d::Unit(second));
        const int i = (first + 1) % 3, j = (first + 2) % 3;
        angles[0] = std::atan2(remaining(j, i), remaining(i, i));
        angles[2] = 0.0;
      }
      Map<Vector3d> row(result);
      row = angles;
      break;
    }
    case 11: {
      Map<Rotation> matrix(result);
      matrix = q.toRotationMatrix();
      break;
    }
    case 20:
    case 21: {
      Index dominant;
      q.vec().cwiseAbs().maxCoeff(&dominant);
      if(q.w() < 0.0 || (q.w() == 0.0 && q.vec()[dominant] < 0.0)) q.coeffs() *= -1.0;
      const double radius = q.vec().stableNorm();
      Map<Vector3d> vector(result);
      vector.setZero();
      if(radius > 0.0) {
        const double angle = 2.0 * std::atan2(radius, q.w());
        vector = (q.vec() / radius) * (operation == 20 ? angle : angle * 180.0 / pi);
      }
      break;
    }
    default:
      return false;
    }
  }
  return true;
}

/**
 * Evaluates the continued fraction used by the regularized incomplete beta.
 */
inline double betaFraction(double a, double b, double x) {
  constexpr double tiny = 1e-300;
  const auto protect = [](double value) { return std::abs(value) < tiny ? std::copysign(tiny, value) : value; };
  double c = 1.0, d = 1.0 / protect(1.0 - (a + b) * x / (a + 1.0));
  double result = d;
  for(int step = 1; step <= 512; ++step) {
    const double twice = 2.0 * step;
    const double terms[] = {
      step * (b - step) * x / ((a + twice - 1.0) * (a + twice)),
      -(a + step) * (a + b + step) * x / ((a + twice) * (a + twice + 1.0))
    };
    double change = 1.0;
    for(double term : terms) {
      d = 1.0 / protect(1.0 + term * d);
      c = protect(1.0 + term / c);
      change = d * c;
      result *= change;
    }
    if(std::abs(change - 1.0) <= 8.0 * std::numeric_limits<double>::epsilon()) break;
  }
  return result;
}

/**
 * Returns the two-sided Student t tail probability.
 */
inline double regularizedBeta(double a, double b, double x) {
  if(x <= 0.0 || x >= 1.0) return std::clamp(x, 0.0, 1.0);
  const double factor = std::exp(std::lgamma(a + b) - std::lgamma(a) - std::lgamma(b) +
    a * std::log(x) + b * std::log1p(-x));
  const double value = x < (a + 1.0) / (a + b + 2.0) ?
    factor * betaFraction(a, b, x) / a : 1.0 - factor * betaFraction(b, a, 1.0 - x) / b;
  return std::clamp(value, 0.0, 1.0);
}

inline double studentTail(double statistic, double degrees) {
  if(degrees <= 0 || std::isnan(statistic)) return std::numeric_limits<double>::quiet_NaN();
  if(statistic == 0.0) return 1.0;
  if(!std::isfinite(statistic)) return 0.0;
  const double ratio = std::abs(statistic) / std::sqrt(degrees);
  if(ratio < 1.0) return 1.0 - regularizedBeta(0.5, degrees / 2.0, ratio * ratio / (1.0 + ratio * ratio));
  return regularizedBeta(degrees / 2.0, 0.5, 1.0 / (1.0 + ratio * ratio));
}

/**
 * Finds the positive Student t critical value for a two-sided probability.
 */
inline double studentCritical(double alpha, double degrees) {
  double lower = 0.0, upper = 1.0;
  while(studentTail(upper, degrees) > alpha && std::isfinite(upper)) upper *= 2.0;
  if(!std::isfinite(upper)) return upper;
  for(int step = 0; step < 64; ++step) {
    const double middle = lower + (upper - lower) / 2.0;
    if(studentTail(middle, degrees) > alpha) lower = middle;
    else upper = middle;
  }
  return lower + (upper - lower) / 2.0;
}

/** Evaluates the requested tail of the regularized incomplete gamma. */
inline double gammaProbability(double a, double x, bool upper) {
  if(x == 0.0 || std::isinf(x)) return upper == (x == 0.0) ? 1.0 : 0.0;
  const double factor = std::exp(a * std::log(x) - x - std::lgamma(a));
  double probability;
  const bool computed_upper = x >= a + 1.0;
  if(computed_upper) {
    constexpr double tiny = 1e-300;
    double b = x + 1.0 - a, c = 1.0 / tiny, d = 1.0 / b, fraction = d;
    for(int step = 1; step <= 100000; step++) {
      const double term = -step * (step - a);
      b += 2.0;
      d = 1.0 / std::max(tiny, std::abs(term * d + b)) * std::copysign(1.0, term * d + b);
      const double next = b + term / c;
      c = std::copysign(std::max(tiny, std::abs(next)), next);
      const double change = c * d;
      fraction *= change;
      if(std::abs(change - 1.0) < 2e-15) break;
    }
    probability = factor * fraction;
  } else {
    double term = 1.0 / a, sum = term;
    for(int step = 1; step <= 100000; step++) {
      term *= x / (a + step);
      sum += term;
      if(term < sum * 2e-15) break;
    }
    probability = factor * sum;
  }
  return std::clamp(computed_upper == upper ? probability : 1.0 - probability, 0.0, 1.0);
}

/** Evaluates scalar normal, binomial, Poisson and chi-square probabilities. */
inline double distribution(int operation, double x, double a, double b, bool upper) {
  const double nan = std::numeric_limits<double>::quiet_NaN();
  const double inf = std::numeric_limits<double>::infinity();
  if(std::isnan(x) || !std::isfinite(a)) return nan;
  if(operation <= 1) {
    if(!std::isfinite(b) || b <= 0.0) return nan;
    if(operation == 0) return 0.5 * std::erfc((upper ? x - a : a - x) / b / std::sqrt(2.0));
    if(x < 0.0 || x > 1.0) return nan;
    if(x == 0.0 || x == 1.0) return x == 0.0 ? -inf : inf;
    if(x == 0.5) return a;
    const double target = std::min(x, 1.0 - x);
    double low = 0.0, high = 40.0;
    for(int step = 0; step < 70; step++) {
      const double middle = (low + high) / 2.0;
      if(0.5 * std::erfc(middle / std::sqrt(2.0)) > target) low = middle;
      else high = middle;
    }
    return a + std::copysign(b * (low + high) / 2.0, x - 0.5);
  }
  if(operation == 6) return a > 0.0 && x >= 0.0 ? gammaProbability(a / 2.0, x / 2.0, true) : nan;
  if(a < 0.0) return nan;
  const double k = std::floor(x);
  const bool cumulative = operation == 3 || operation == 5;
  if(operation <= 3) {
    if(a != std::floor(a) || !(b >= 0.0 && b <= 1.0)) return nan;
    if(k < 0.0 || k >= a || b == 0.0 || b == 1.0) {
      if(cumulative) {
        const bool lower_one = k >= a || (k >= 0.0 && b == 0.0);
        return lower_one != upper;
      }
      if(x != k || k < 0.0 || k > a) return 0.0;
      if(b == 0.0 || b == 1.0) return k == (b == 0.0 ? 0.0 : a);
    }
    if(cumulative) return upper ?
      regularizedBeta(k + 1.0, a - k, b) : regularizedBeta(a - k, k + 1.0, 1.0 - b);
    if(x != k) return 0.0;
    return std::exp(std::lgamma(a + 1.0) - std::lgamma(k + 1.0) - std::lgamma(a - k + 1.0) +
      k * std::log(b) + (a - k) * std::log1p(-b));
  }
  if(k < 0.0 || k == inf || a == 0.0) {
    if(cumulative) return (k >= 0.0) != upper;
    return x == 0.0 && a == 0.0;
  }
  if(cumulative) return gammaProbability(k + 1.0, a, !upper);
  if(x != k) return 0.0;
  return std::exp(k * std::log(a) - a - std::lgamma(k + 1.0));
}

/** Computes one-sample, pooled or Welch Student t inference. */
inline void tTest(const double* x, int nx, const double* y, int ny, double center,
    int method, int tail, double alpha, double* output) {
  const auto moments = [](const double* values, int length) {
    double count = 0.0, mean = 0.0, squared = 0.0;
    for(int index = 0; index < length; index++) {
      const double value = values[index];
      if(std::isnan(value)) continue;
      const double offset = value - mean;
      mean += offset / ++count;
      squared += offset * (value - mean);
    }
    return std::array<double, 3>{count, mean, squared / (count - 1.0)};
  };
  const auto [n, mean, variance] = moments(x, nx);
  const auto [m, other, other_variance] = moments(y, ny);
  const double nan = std::numeric_limits<double>::quiet_NaN();
  std::fill_n(output, 7, nan);
  if(n < 2.0 || (method && m < 2.0)) return;
  double degrees = n - 1.0, se = std::sqrt(variance / n), sd = std::sqrt(variance);
  if(method == 1) {
    degrees = n + m - 2.0;
    sd = std::sqrt(((n - 1.0) * variance + (m - 1.0) * other_variance) / degrees);
    se = sd * std::sqrt(1.0 / n + 1.0 / m);
  } else if(method == 2) {
    const double v1 = variance / n, v2 = other_variance / m;
    const double fraction = (v1 + v2) == 0.0 ? 0.5 : v1 / (v1 + v2);
    degrees = 1.0 / (fraction * fraction / (n - 1.0) + (1.0 - fraction) * (1.0 - fraction) / (m - 1.0));
    se = std::sqrt(v1 + v2);
  }
  const double estimate = mean - (method ? other : 0.0);
  const double statistic = (estimate - center) / se, probability = studentTail(statistic, degrees);
  const double inf = std::numeric_limits<double>::infinity();
  const double cutoff = tail == 0 ? studentCritical(alpha, degrees) :
    std::copysign(studentCritical(2.0 * std::min(alpha, 1.0 - alpha), degrees), 0.5 - alpha);
  output[0] = statistic;
  output[1] = tail == 0 ? probability : ((statistic * tail >= 0) ? probability / 2.0 : 1.0 - probability / 2.0);
  output[2] = tail == -1 ? -inf : estimate - cutoff * se;
  output[3] = tail == 1 ? inf : estimate + cutoff * se;
  output[4] = degrees;
  output[5] = sd;
  if(method == 2) output[6] = std::sqrt(other_variance);
}

/** Trains a numeric CART model using Gini impurity or squared error. */
inline int decisionTree(const double* x, const double* y, int rows, int columns, int classes,
    int min_leaf, int min_parent, int max_splits, const double* feature_priority,
    int features_per_split, double* output) {
  std::vector<std::vector<int>> pending(1);
  pending[0].resize(rows);
  std::iota(pending[0].begin(), pending[0].end(), 0);
  int splits = 0;
  for(std::size_t node = 0; node < pending.size(); node++) {
    std::vector<int> observations = std::move(pending[node]);
    double* current = output + node * 5;
    current[0] = -1.0;
    const int count = static_cast<int>(observations.size());
    std::vector<int> totals(classes, 0);
    double mean = 0.0;
    if(classes) {
      for(int row : observations) totals[static_cast<int>(y[row])]++;
      current[1] = std::max_element(totals.begin(), totals.end()) - totals.begin();
      if(totals[static_cast<int>(current[1])] == count) continue;
    } else {
      for(int row : observations) mean += y[row] / count;
      current[1] = mean;
    }
    if(count < min_parent || min_leaf > count / 2 || splits >= max_splits) continue;
    int best_column = -1, best_index = 0;
    double best_gain = 0.0, threshold = 0.0;
    double total_sum = 0.0;
    if(!classes) for(int row : observations) total_sum += y[row] - mean;
    std::vector<int> features(columns);
    std::iota(features.begin(), features.end(), 0);
    if(features_per_split < columns) {
      const double* priorities = feature_priority + node * columns;
      std::stable_sort(features.begin(), features.end(),
        [priorities](int a, int b) { return priorities[a] < priorities[b]; });
    }
    std::vector<int> best_order;
    for(int feature = 0; feature < features_per_split; feature++) {
      const int col = features[feature];
      const auto value = [&](int index) { return x[static_cast<std::size_t>(index) * columns + col]; };
      std::stable_sort(observations.begin(), observations.end(),
        [&](int a, int b) { return value(a) < value(b); });
      std::vector<int> left(classes, 0), right = totals;
      double left_sum = 0.0, left_square = 0.0, right_square = 0.0;
      for(int total : totals) right_square += static_cast<double>(total) * total;
      const double combined_square = right_square;
      bool improved = false;
      for(int index = 1; index <= count - min_leaf; index++) {
        if(classes) {
          const int label = static_cast<int>(y[observations[index - 1]]);
          left_square += 2.0 * left[label]++ + 1.0;
          right_square -= 2.0 * right[label]-- - 1.0;
        } else {
          left_sum += y[observations[index - 1]] - mean;
        }
        const double first = value(observations[index - 1]), last = value(observations[index]);
        if(index < min_leaf || first == last) continue;
        const double gain = classes ? left_square / index + right_square / (count - index) - combined_square / count :
          (left_sum / index - (total_sum - left_sum) / (count - index)) *
          (left_sum / index - (total_sum - left_sum) / (count - index)) * index * (count - index) / count;
        if(gain > best_gain) {
          best_gain = gain;
          best_column = col;
          best_index = index;
          const double middle = first / 2.0 + last / 2.0;
          threshold = middle > first ? middle : last;
          improved = true;
        }
      }
      if(improved) best_order = observations;
    }
    if(best_column < 0) continue;
    current[0] = best_column;
    current[2] = threshold;
    current[3] = pending.size();
    current[4] = pending.size() + 1;
    pending.emplace_back(best_order.begin(), best_order.begin() + best_index);
    pending.emplace_back(best_order.begin() + best_index, best_order.end());
    splits++;
  }
  return static_cast<int>(pending.size());
}

/** Estimates means and sample standard deviations within Gaussian classes. */
inline void gaussianBayesFit(const double* x, const double* y, int rows, int columns,
    int classes, double* model) {
  const auto stride = 1 + 2 * columns;
  std::fill_n(model, static_cast<std::size_t>(classes) * stride, 0.0);
  for(int row = 0; row < rows; row++) {
    auto* group = model + static_cast<int>(y[row]) * stride;
    const double count = ++group[0];
    for(int col = 0; col < columns; col++) {
      const double value = x[static_cast<std::size_t>(row) * columns + col];
      double& mean = group[1 + col], &squared = group[1 + columns + col];
      const double offset = value - mean;
      mean += offset / count;
      squared += offset * (value - mean);
    }
  }
  for(int label = 0; label < classes; label++) {
    auto* group = model + label * stride;
    for(int col = 0; col < columns; col++) {
      group[1 + columns + col] = std::sqrt(group[1 + columns + col] / std::max(1.0, group[0] - 1.0));
    }
    group[0] /= rows;
  }
}

/** Scores Gaussian classes using the fitted prior and independent predictor likelihoods. */
inline void gaussianBayesPredict(const double* x, int rows, int columns,
    const double* model, int classes, double* output) {
  const auto stride = 1 + 2 * columns;
  for(int row = 0; row < rows; row++) {
    int best = 0;
    double best_score = -std::numeric_limits<double>::infinity();
    for(int label = 0; label < classes; label++) {
      const double* group = model + label * stride;
      const auto* values = x + static_cast<std::size_t>(row) * columns;
      double score = std::log(group[0]);
      for(int col = 0; col < columns; col++) {
        const double mean = group[1 + col];
        const double sigma = std::max(group[1 + columns + col],
          std::numeric_limits<double>::epsilon() * std::max(1.0, std::abs(mean)));
        const double offset = (values[col] - mean) / sigma;
        score -= std::log(sigma) + 0.5 * offset * offset;
      }
      if(score > best_score) {
        best_score = score;
        best = label;
      }
    }
    output[row] = best;
  }
}

/** Computes an agglomerative linkage matrix from condensed dissimilarities. */
inline void hierarchicalLinkage(const double* input, int rows, int method, double* output) {
  std::vector<double> distances(static_cast<std::size_t>(rows) * rows, 0.0);
  const auto at = [&](int i, int j) -> double& { return distances[static_cast<std::size_t>(i) * rows + j]; };
  std::vector<int> ids(rows), sizes(rows, 1);
  std::iota(ids.begin(), ids.end(), 1);
  for(int i = 0; i < rows; i++) {
    for(int j = i + 1; j < rows; j++) at(i, j) = at(j, i) = *input++;
  }
  for(int merge = 0; merge < rows - 1; merge++) {
    int left = -1, right = -1;
    double height = std::numeric_limits<double>::infinity();
    for(int i = 0; i < rows; i++) {
      if(!sizes[i]) continue;
      for(int j = i + 1; j < rows; j++) {
        if(!sizes[j]) continue;
        if(left < 0 || at(i, j) < height || (at(i, j) == height &&
            std::minmax(ids[i], ids[j]) < std::minmax(ids[left], ids[right]))) {
          height = at(i, j);
          left = i;
          right = j;
        }
      }
    }
    const auto [lo, hi] = std::minmax(ids[left], ids[right]);
    output[3 * merge] = lo;
    output[3 * merge + 1] = hi;
    output[3 * merge + 2] = height;
    const double left_size = sizes[left], right_size = sizes[right], total = left_size + right_size;
    for(int i = 0; i < rows; i++) {
      if(!sizes[i] || i == left || i == right) continue;
      const double a = at(left, i), b = at(right, i);
      double value;
      switch(method) {
        case 0: value = std::min(a, b); break;
        case 1: value = std::max(a, b); break;
        case 2: value = (left_size * a + right_size * b) / total; break;
        case 3: value = (a + b) / 2.0; break;
        case 4: value = std::sqrt(std::max(0.0, (left_size * a * a + right_size * b * b) / total -
          left_size * right_size / (total * total) * height * height)); break;
        case 5: value = std::sqrt(std::max(0.0, (a * a + b * b) / 2.0 - height * height / 4.0)); break;
        default: value = std::sqrt(std::max(0.0, ((left_size + sizes[i]) * a * a +
          (right_size + sizes[i]) * b * b - sizes[i] * height * height) / (total + sizes[i]))); break;
      }
      at(left, i) = at(i, left) = value;
    }
    ids[left] = rows + merge + 1;
    sizes[left] += sizes[right];
    sizes[right] = 0;
  }
}

/** Computes empirical ROC points and their trapezoidal area, grouping tied scores. */
inline int rocCurve(const double* labels, const double* scores, int length, double* output) {
  std::vector<int> order(length);
  std::iota(order.begin(), order.end(), 0);
  std::stable_sort(order.begin(), order.end(), [&](int a, int b) { return scores[a] > scores[b]; });
  const double positives = std::accumulate(labels, labels + length, 0.0), negatives = length - positives;
  if(positives == 0.0 || negatives == 0.0) return 0;
  output[0] = 0.0;
  output[1] = 0.0;
  output[2] = 0.0;
  output[3] = std::numeric_limits<double>::infinity();
  double fp = 0.0, tp = 0.0;
  int point = 1;
  for(int index = 0; index < length;) {
    const double score = scores[order[index]];
    do {
      const double positive = labels[order[index++]];
      tp += positive;
      fp += 1.0 - positive;
    } while(index < length && scores[order[index]] == score);
    double* row = output + 1 + 3 * point;
    row[0] = fp / negatives;
    row[1] = tp / positives;
    row[2] = score;
    output[0] += (row[0] - row[-3]) * (row[1] + row[-2]) / 2.0;
    point++;
  }
  return point;
}

/**
 * Fits ordinary least squares with column scaling and rank-revealing pivoted QR.
 */
inline bool linearModel(const double* input, const double* response, int rows, int columns,
    bool intercept, double* output) {
  using RowMatrix = Matrix<double, Dynamic, Dynamic, RowMajor>;
  const int terms = columns + static_cast<int>(intercept);
  if(rows < 1 || columns < 1) return false;
  MatrixXd design(rows, terms);
  if(intercept) design.col(0).setOnes();
  design.rightCols(columns) = Map<const RowMatrix>(input, rows, columns);
  VectorXd scales = design.cwiseAbs().colwise().maxCoeff().transpose();
  for(int i = 0; i < terms; ++i) {
    if(scales[i] == 0.0) scales[i] = 1.0;
    design.col(i) /= scales[i];
  }
  const Map<const VectorXd> y(response, rows);
  double y_scale = y.cwiseAbs().maxCoeff();
  if(y_scale == 0.0) y_scale = 1.0;
  const VectorXd scaled_y = y / y_scale;
  const ColPivHouseholderQR<MatrixXd> qr(design);
  const int rank = static_cast<int>(qr.rank()), degrees = rows - rank;
  VectorXd pivoted = VectorXd::Zero(terms);
  if(rank > 0) {
    const VectorXd rotated = qr.householderQ().adjoint() * scaled_y;
    pivoted.head(rank) = qr.matrixR().topLeftCorner(rank, rank).triangularView<Upper>().solve(rotated.head(rank));
  }
  const VectorXd coefficients = qr.colsPermutation() * pivoted;
  const VectorXd fitted = design * coefficients;
  const VectorXd residuals = scaled_y - fitted;
  const double sse = residuals.squaredNorm();
  const double sst = intercept ? (scaled_y.array() - scaled_y.mean()).matrix().squaredNorm() : scaled_y.squaredNorm();
  const double nan = std::numeric_limits<double>::quiet_NaN();
  const double rmse = degrees > 0 ? std::sqrt(sse / degrees) : nan;
  MatrixXd inverse_r = MatrixXd::Zero(terms, terms);
  if(rank > 0) {
    inverse_r.topLeftCorner(rank, rank) = qr.matrixR().topLeftCorner(rank, rank)
      .triangularView<Upper>().solve(MatrixXd::Identity(rank, rank));
  }
  const MatrixXd factor = qr.colsPermutation() * inverse_r;
  const MatrixXd covariance = factor * factor.transpose();
  output[0] = rank;
  output[1] = rmse;
  output[2] = y_scale;
  output[3] = (sse * y_scale) * y_scale;
  output[4] = (sst * y_scale) * y_scale;
  output[5] = sst > 0 ? 1.0 - sse / sst : nan;
  output[6] = sst > 0 && degrees > 0 ? 1.0 - (sse / sst) * (rows - static_cast<int>(intercept)) / degrees : nan;
  output += 7;
  Map<VectorXd>(output, terms) = coefficients;
  output += terms;
  Map<VectorXd>(output, terms) = scales;
  output += terms;
  Map<RowMatrix>(output, terms, terms) = covariance;
  output += static_cast<std::size_t>(terms) * terms;
  for(int i = 0; i < terms; ++i) {
    const double se = rmse * std::sqrt(covariance(i, i));
    const double statistic = se > 0 ? coefficients[i] / se :
      (se == 0 && coefficients[i] != 0 ? std::copysign(std::numeric_limits<double>::infinity(), coefficients[i]) : nan);
    output[i] = statistic;
    output[terms + i] = studentTail(statistic, degrees);
  }
  output += 2 * terms;
  Map<VectorXd>(output, rows) = fitted * y_scale;
  output += rows;
  Map<VectorXd>(output, rows) = residuals * y_scale;
  output += rows;
  for(int row = 0; row < rows; ++row) {
    const double leverage = (design.row(row) * factor).squaredNorm();
    const double denominator = rmse * std::sqrt(std::max(0.0, 1.0 - leverage));
    output[row] = denominator > 0 ? residuals[row] / denominator : nan;
  }
  return true;
}

/**
 * Predicts responses or intervals using the stored scaled regression coefficients.
 */
inline bool linearPrediction(const double* input, int rows, int columns, bool intercept,
    const double* model, int degrees, int interval, double alpha, double* output) {
  using RowMatrix = Matrix<double, Dynamic, Dynamic, RowMajor>;
  const int terms = columns + static_cast<int>(intercept);
  if(rows < 0 || columns < 1) return false;
  const Map<const RowMatrix> observations(input, rows, columns);
  const Map<const VectorXd> coefficients(model + 7, terms), scales(model + 7 + terms, terms);
  const Map<const RowMatrix> covariance(model + 7 + 2 * terms, terms, terms);
  const double critical = interval && degrees > 0 ? studentCritical(alpha, degrees) :
    std::numeric_limits<double>::quiet_NaN();
  VectorXd design(terms);
  for(int row = 0; row < rows; ++row) {
    if(intercept) design[0] = 1.0;
    design.tail(columns) = observations.row(row).transpose();
    design.array() /= scales.array();
    const double predicted = design.dot(coefficients);
    *output++ = predicted * model[2];
    if(interval) {
      const double variance = std::max(0.0, design.dot(covariance * design)) + (interval == 2 ? 1.0 : 0.0);
      const double width = critical * model[1] * std::sqrt(variance);
      *output++ = (predicted - width) * model[2];
      *output++ = (predicted + width) * model[2];
    }
  }
  return true;
}

/**
 * Runs squared-Euclidean k-means with seeded initialization and an explicit empty-cluster policy.
 */
inline bool kmeans(const double* input, int rows, int columns, int k, const double* initial,
    const double* random, int start, int empty, int iterations, double* output) {
  using RowMatrix = Matrix<double, Dynamic, Dynamic, RowMajor>;
  if(k < 1 || k > rows || columns < 1 || iterations < 1) return false;
  const Map<const RowMatrix> raw(input, rows, columns);
  double scale = raw.cwiseAbs().maxCoeff();
  if(start == 0) scale = std::max(scale, Map<const RowMatrix>(initial, k, columns).cwiseAbs().maxCoeff());
  if(scale == 0.0) scale = 1.0;
  const RowMatrix samples = raw / scale;
  RowMatrix centers(k, columns);
  std::vector<bool> active(k, true);
  if(start == 0) {
    centers = Map<const RowMatrix>(initial, k, columns) / scale;
  } else if(start == 3) {
    const RowVectorXd low = samples.colwise().minCoeff(), high = samples.colwise().maxCoeff();
    for(int c = 0; c < k; ++c) {
      const Map<const RowVectorXd> draw(random + static_cast<std::size_t>(c) * columns, columns);
      centers.row(c) = (low.array() + (high - low).array() * draw.array()).matrix();
    }
  } else {
    VectorXd nearest = VectorXd::Constant(rows, std::numeric_limits<double>::infinity());
    std::vector<int> available(rows);
    for(int row = 0; row < rows; ++row) available[row] = row;
    for(int c = 0; c < k; ++c) {
      int selected = std::min(static_cast<int>(available.size() * random[c]), static_cast<int>(available.size()) - 1);
      if(start == 1 && c > 0) {
        double total = 0;
        for(int row : available) total += nearest[row];
        if(total > 0.0) {
          const double target = total * random[c];
          double cumulative = 0.0;
          selected = static_cast<int>(available.size()) - 1;
          for(int j = 0; j < static_cast<int>(available.size()); ++j) {
            cumulative += nearest[available[j]];
            if(cumulative > target) {
              selected = j;
              break;
            }
          }
        }
      }
      centers.row(c) = samples.row(available[selected]);
      available[selected] = available.back();
      available.pop_back();
      if(start == 1) {
        for(int row : available) nearest[row] = std::min(nearest[row], (samples.row(row) - centers.row(c)).squaredNorm());
      }
    }
  }
  const double nan = std::numeric_limits<double>::quiet_NaN();
  VectorXi labels = VectorXi::Constant(rows, -1);
  VectorXd loss(rows);
  bool converged = false;
  int iteration = 0;
  for(; iteration < iterations && !converged; ++iteration) {
    const VectorXi previous = labels;
    VectorXi counts = VectorXi::Zero(k);
    RowMatrix sums = RowMatrix::Zero(k, columns);
    for(int row = 0; row < rows; ++row) {
      int best = labels[row];
      double distance = best >= 0 && active[best] ? (samples.row(row) - centers.row(best)).squaredNorm() :
        std::numeric_limits<double>::infinity();
      for(int c = 0; c < k; ++c) {
        if(!active[c]) continue;
        const double candidate = (samples.row(row) - centers.row(c)).squaredNorm();
        if(candidate < distance) {
          best = c;
          distance = candidate;
        }
      }
      labels[row] = best;
      loss[row] = distance;
      counts[best]++;
      sums.row(best) += samples.row(row);
    }
    for(int c = 0; c < k; ++c) {
      if(counts[c] || !active[c]) continue;
      if(empty == 1) return false;
      if(empty == 2) {
        active[c] = false;
        continue;
      }
      int selected = -1;
      for(int row = 0; row < rows; ++row) {
        if(counts[labels[row]] > 1 && (selected < 0 || loss[row] > loss[selected])) selected = row;
      }
      if(selected < 0) return false;
      const int donor = labels[selected];
      counts[donor]--;
      sums.row(donor) -= samples.row(selected);
      labels[selected] = c;
      counts[c] = 1;
      sums.row(c) = samples.row(selected);
    }
    for(int c = 0; c < k; ++c) {
      if(active[c]) centers.row(c) = sums.row(c) / counts[c];
      else centers.row(c).setConstant(nan);
    }
    converged = labels == previous;
  }
  output[0] = iteration;
  output[1] = converged ? 1.0 : 0.0;
  output += 2;
  Map<VectorXd>(output, rows) = labels.cast<double>().array() + 1.0;
  output += rows;
  Map<RowMatrix>(output, k, columns) = centers * scale;
  output += static_cast<std::size_t>(k) * columns;
  Map<VectorXd> sum(output, k);
  sum.setZero();
  output += k;
  double objective = 0.0;
  for(int row = 0; row < rows; ++row) {
    for(int c = 0; c < k; ++c) {
      const double distance = (samples.row(row) - centers.row(c)).squaredNorm();
      *output++ = (distance * scale) * scale;
      if(c == labels[row]) {
        sum[c] += distance;
        objective += distance;
      }
    }
  }
  for(int c = 0; c < k; ++c) sum[c] = active[c] ? (sum[c] * scale) * scale : nan;
  *output = objective;
  return true;
}

/**
 * Fits SIMPLS components by deflating the predictor-response covariance.
 */
inline bool partialLeastSquares(const double* predictors, const double* response, int rows,
    int nx, int ny, int count, bool intercept, double* output) {
  using RowMatrix = Matrix<double, Dynamic, Dynamic, RowMajor>;
  if(rows < 1 || nx < 1 || ny < 1 || count < 1 || count > std::min(nx, rows - static_cast<int>(intercept))) return false;
  const Map<const RowMatrix> x_raw(predictors, rows, nx), y_raw(response, rows, ny);
  double xs = x_raw.cwiseAbs().maxCoeff(), ys = y_raw.cwiseAbs().maxCoeff();
  if(xs == 0.0) xs = 1.0;
  if(ys == 0.0) ys = 1.0;
  MatrixXd x = x_raw / xs, y = y_raw / ys;
  RowVectorXd mean_x = RowVectorXd::Zero(nx), mean_y = RowVectorXd::Zero(ny);
  if(intercept) {
    mean_x = x.colwise().mean();
    mean_y = y.colwise().mean();
    x.rowwise() -= mean_x;
    y.rowwise() -= mean_y;
  }
  MatrixXd cross = x.transpose() * y;
  MatrixXd weights = MatrixXd::Zero(nx, count), load_x = MatrixXd::Zero(nx, count),
    load_y = MatrixXd::Zero(ny, count), scores = MatrixXd::Zero(rows, count),
    response_scores = MatrixXd::Zero(rows, count), axes(nx, count);
  MatrixXd remaining_x = x, remaining_y = y;
  const double total_x = x.squaredNorm(), total_y = y.squaredNorm();
  const double tolerance = std::numeric_limits<double>::epsilon() * std::max({rows, nx, ny}) * cross.norm();
  const double nan = std::numeric_limits<double>::quiet_NaN();
  RowMatrix explained(2, count), mse(2, count + 1);
  explained.row(0).setConstant(total_x == 0.0 ? nan : 0.0);
  explained.row(1).setConstant(total_y == 0.0 ? nan : 0.0);
  mse(0, 0) = ((total_x / rows) * xs) * xs;
  mse(1, 0) = ((total_y / rows) * ys) * ys;
  int rank = 0;
  for(; rank < count; ++rank) {
    const JacobiSVD<MatrixXd> svd(cross, ComputeThinU);
    if(svd.info() != Success) return false;
    if(svd.singularValues()[0] <= tolerance) break;
    VectorXd weight = svd.matrixU().col(0);
    Index strongest;
    weight.cwiseAbs().maxCoeff(&strongest);
    if(weight[strongest] < 0) weight = -weight;
    VectorXd score = x * weight;
    // Keep the score orthogonal without changing its representation in predictor space.
    for(int pass = 0; pass < 2 && rank; ++pass) {
      const VectorXd projection = scores.leftCols(rank).transpose() * score;
      score.noalias() -= scores.leftCols(rank) * projection;
      weight.noalias() -= weights.leftCols(rank) * projection;
    }
    const double length = score.norm();
    if(length <= std::numeric_limits<double>::epsilon() * std::sqrt(total_x)) break;
    score /= length;
    weight /= length;
    const VectorXd p = x.transpose() * score, q = y.transpose() * score;
    VectorXd axis = p;
    for(int pass = 0; pass < 2 && rank; ++pass) {
      const VectorXd projection = axes.leftCols(rank).transpose() * axis;
      axis.noalias() -= axes.leftCols(rank) * projection;
    }
    const double axis_length = axis.norm();
    if(axis_length <= std::numeric_limits<double>::epsilon() * p.norm()) break;
    axis /= axis_length;
    const RowVectorXd projection = axis.transpose() * cross;
    cross.noalias() -= axis * projection;
    axes.col(rank) = axis;
    weights.col(rank) = weight;
    scores.col(rank) = score;
    load_x.col(rank) = p;
    load_y.col(rank) = q;
    VectorXd y_score = y * q;
    if(rank) {
      const VectorXd components = scores.leftCols(rank).transpose() * y_score;
      y_score.noalias() -= scores.leftCols(rank) * components;
    }
    response_scores.col(rank) = (y_score * ys) * ys;
    remaining_x.noalias() -= score * p.transpose();
    remaining_y.noalias() -= score * q.transpose();
    if(total_x > 0) explained(0, rank) = p.squaredNorm() / total_x;
    if(total_y > 0) explained(1, rank) = q.squaredNorm() / total_y;
    mse(0, rank + 1) = ((remaining_x.squaredNorm() / rows) * xs) * xs;
    mse(1, rank + 1) = ((remaining_y.squaredNorm() / rows) * ys) * ys;
  }
  for(int component = rank; component < count; ++component) mse.col(component + 1) = mse.col(rank);
  MatrixXd beta(nx + static_cast<int>(intercept), ny);
  const MatrixXd scaled_beta = weights * load_y.transpose();
  beta.bottomRows(nx) = (scaled_beta / xs) * ys;
  if(intercept) beta.row(0) = (mean_y - mean_x * scaled_beta) * ys;
  VectorXd t2 = VectorXd::Zero(rows);
  if(rows > 1 && rank) {
    MatrixXd centered = scores.leftCols(rank);
    const RowVectorXd means = centered.colwise().mean();
    centered.rowwise() -= means;
    for(int component = 0; component < rank; ++component) {
      const double divisor = centered.col(component).squaredNorm() / (rows - 1);
      if(divisor > 0) t2.array() += centered.col(component).array().square() / divisor;
    }
  }
  *output++ = rank;
  const auto write = [&output](const auto& data) {
    Map<RowMatrix>(output, data.rows(), data.cols()) = data;
    output += data.size();
  };
  write(load_x * xs);
  write(load_y * ys);
  write(scores);
  write(response_scores);
  write(beta);
  write(explained);
  write(mse);
  write(weights / xs);
  write(t2);
  write(remaining_x * xs);
  write(remaining_y * ys);
  return true;
}

/**
 * Partitions sorted observations into optimal contiguous least-squares clusters.
 */
inline int clusteredKmeans(const double* input, int n, int k, double* sorted, double* endpoints) {
  if(k < 1 || k > n) return 0;
  std::copy(input, input + n, sorted);
  std::sort(sorted, sorted + n);
  if(k == 1 || sorted[0] == sorted[n - 1]) {
    endpoints[0] = n;
    return 1;
  }
  if(k == n) {
    for(int i = 0; i < n; ++i) endpoints[i] = i + 1;
    return k;
  }
  const long double center = sorted[n / 2];
  const long double scale = std::max(std::abs(sorted[0]), std::abs(sorted[n - 1]));
  std::vector<long double> sums(n + 1), squares(n + 1);
  for(int i = 0; i < n; ++i) {
    const long double value = (static_cast<long double>(sorted[i]) - center) / scale;
    sums[i + 1] = sums[i] + value;
    squares[i + 1] = squares[i] + value * value;
  }
  const auto cost = [&](int start, int end) {
    const long double sum = sums[end] - sums[start];
    return std::max(0.0L, squares[end] - squares[start] - sum * sum / (end - start));
  };
  const long double infinity = std::numeric_limits<long double>::infinity();
  std::vector<long double> previous(n + 1, infinity), current(n + 1, infinity);
  std::vector<int> cuts(static_cast<std::size_t>(k) * (n + 1));
  for(int end = 1; end <= n; ++end) previous[end] = cost(0, end);
  for(int group = 2; group <= k; ++group) {
    // For sorted data, the optimal split is nondecreasing as the endpoint moves right.
    const auto fill = [&](const auto& again, int first, int last, int low, int high) -> void {
      if(first > last) return;
      const int end = first + (last - first) / 2;
      int cut = low;
      long double best = infinity;
      for(int start = low; start <= std::min(high, end - 1); ++start) {
        const long double candidate = previous[start] + cost(start, end);
        if(candidate < best) {
          cut = start;
          best = candidate;
        }
      }
      current[end] = best;
      cuts[static_cast<std::size_t>(group - 1) * (n + 1) + end] = cut;
      again(again, first, end - 1, low, cut);
      again(again, end + 1, last, cut, high);
    };
    fill(fill, group, n - k + group, group - 1, n - k + group - 1);
    previous.swap(current);
  }
  int end = n;
  for(int group = k; group > 0; --group) {
    endpoints[group - 1] = end;
    end = cuts[static_cast<std::size_t>(group - 1) * (n + 1) + end];
  }
  return k;
}

struct RootsResult {
  std::vector<double> real;
  std::vector<double> imag;
};

inline bool roots(const std::vector<double>& coefficients_in,
    RootsResult* result) {
  const double TOLERANCE = 1e-10;
  int degree;
  VectorXd coefficients;
  MatrixXd companion_matrix;
  EigenSolver<MatrixXd> solver;
  VectorXcd roots_values;
  int i;
  double imag_part;

  if(result == nullptr || coefficients_in.size() < 2) {
    return false;
  }

  degree = static_cast<int>(coefficients_in.size()) - 1;
  coefficients.resize(degree + 1);
  for(i = 0; i <= degree; ++i) {
    coefficients(i) = coefficients_in[i];
  }

  companion_matrix = MatrixXd::Zero(degree, degree);
  for(i = 1; i < degree; ++i) {
    companion_matrix(i, i - 1) = 1.0;
  }
  for(i = 0; i < degree; ++i) {
    companion_matrix(i, degree - 1) = -coefficients(degree - i) /
      coefficients(0);
  }

  solver = EigenSolver<MatrixXd>(companion_matrix);
  if(solver.info() != Eigen::Success) return false;
  roots_values = solver.eigenvalues();

  result->real.resize(degree);
  result->imag.resize(degree);
  for(i = 0; i < degree; ++i) {
    imag_part = roots_values(i).imag();
    if(std::abs(imag_part) < TOLERANCE || std::isnan(imag_part)) {
      imag_part = 0.0;
    }
    result->real[i] = roots_values(i).real();
    result->imag[i] = imag_part;
  }

  return true;
}

inline bool cumtrapz(const std::vector<double>& y_in,
    const std::vector<double>* x_in, std::vector<double>* result) {
  std::size_t i;
  double x0;
  double x1;
  double dx;
  double dy;

  if(result == nullptr) {
    return false;
  }
  if(x_in != nullptr && x_in->size() != y_in.size()) {
    return false;
  }

  result->clear();
  if(y_in.empty()) {
    return true;
  }

  result->resize(y_in.size());
  (*result)[0] = 0.0;
  for(i = 1; i < y_in.size(); ++i) {
    x0 = x_in ? (*x_in)[i - 1] : static_cast<double>(i - 1);
    x1 = x_in ? (*x_in)[i] : static_cast<double>(i);
    dx = x1 - x0;
    dy = 0.5 * (y_in[i] + y_in[i - 1]);
    (*result)[i] = (*result)[i - 1] + dx * dy;
  }

  return true;
}

inline bool trapz(const std::vector<double>& y_in,
    const std::vector<double>* x_in, double* result) {
  std::size_t i;
  double x0;
  double x1;
  double dx;
  double dy;
  double total = 0.0;

  if(result == nullptr || y_in.size() < 2) {
    return false;
  }
  if(x_in != nullptr && x_in->size() != y_in.size()) {
    return false;
  }

  for(i = 1; i < y_in.size(); ++i) {
    x0 = x_in ? (*x_in)[i - 1] : static_cast<double>(i - 1);
    x1 = x_in ? (*x_in)[i] : static_cast<double>(i);
    dx = x1 - x0;
    dy = 0.5 * (y_in[i] + y_in[i - 1]);
    total += dx * dy;
  }

  *result = total;
  return true;
}

} // namespace native_module_core

#endif // NATIVE_MODULE_CORE_H
