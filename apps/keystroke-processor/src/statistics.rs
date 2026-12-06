//! Statistical utilities for keystroke analysis

#![allow(dead_code)]

use statrs::distribution::{StudentsT, ContinuousCDF};

/// Compute mean and standard deviation
pub fn mean_std_dev(values: &[f64]) -> (f64, f64) {
    if values.is_empty() {
        return (0.0, 0.0);
    }
    let mean = values.iter().sum::<f64>() / values.len() as f64;
    let std_dev = if values.len() > 1 {
        let variance = values.iter().map(|&x| (x - mean).powi(2)).sum::<f64>() / values.len() as f64;
        variance.sqrt()
    } else {
        0.0
    };
    (mean, std_dev)
}

/// Compute percentile
pub fn percentile(values: &[f64], p: f64) -> f64 {
    if values.is_empty() {
        return 0.0;
    }
    let mut sorted = values.to_vec();
    sorted.sort_by(|a, b| a.partial_cmp(b).unwrap());
    let idx = (p * (sorted.len() - 1) as f64).round() as usize;
    sorted[idx.min(sorted.len() - 1)]
}

/// Compute median
pub fn median(values: &[f64]) -> f64 {
    percentile(values, 0.5)
}

/// Compute interquartile range (IQR)
pub fn iqr(values: &[f64]) -> f64 {
    percentile(values, 0.75) - percentile(values, 0.25)
}

/// Detect outliers using IQR method
pub fn detect_outliers_iqr(values: &[f64]) -> Vec<bool> {
    if values.len() < 4 {
        return vec![false; values.len()];
    }
    let q1 = percentile(values, 0.25);
    let q3 = percentile(values, 0.75);
    let iqr_val = q3 - q1;
    let lower = q1 - 1.5 * iqr_val;
    let upper = q3 + 1.5 * iqr_val;

    values.iter().map(|&v| v < lower || v > upper).collect()
}

/// Z-score normalization
pub fn z_scores(values: &[f64]) -> Vec<f64> {
    let (mean, std_dev) = mean_std_dev(values);
    if std_dev == 0.0 {
        return vec![0.0; values.len()];
    }
    values.iter().map(|&v| (v - mean) / std_dev).collect()
}

/// Gaussian probability density
pub fn gaussian_pdf(x: f64, mean: f64, std_dev: f64) -> f64 {
    if std_dev <= 0.0 {
        return if (x - mean).abs() < 1e-10 { 1.0 } else { 0.0 };
    }
    let z = (x - mean) / std_dev;
    (-0.5 * z * z).exp() / (std_dev * (2.0 * std::f64::consts::PI).sqrt())
}

/// Gaussian similarity (0-1)
pub fn gaussian_similarity(x: f64, mean: f64, std_dev: f64) -> f64 {
    if std_dev <= 0.0 {
        return if (x - mean).abs() < 1.0 { 1.0 } else { 0.0 };
    }
    let z = (x - mean).abs() / std_dev;
    (-0.5 * z * z).exp()
}

/// Confidence interval for mean (using t-distribution)
pub fn confidence_interval(values: &[f64], confidence: f64) -> (f64, f64) {
    if values.len() < 2 {
        let mean = values.iter().sum::<f64>() / values.len().max(1) as f64;
        return (mean, mean);
    }

    let (mean, std_dev) = mean_std_dev(values);
    let n = values.len() as f64;
    let se = std_dev / n.sqrt();

    // t-distribution critical value
    let df = n - 1.0;
    let alpha = 1.0 - confidence;
    let t = match StudentsT::new(0.0, 1.0, df) {
        Ok(dist) => dist.inverse_cdf(1.0 - alpha / 2.0),
        Err(_) => 1.96, // fallback to normal for large df
    };

    let margin = t * se;
    (mean - margin, mean + margin)
}

/// Coefficient of variation
pub fn coefficient_of_variation(values: &[f64]) -> f64 {
    let (mean, std_dev) = mean_std_dev(values);
    if mean == 0.0 { 0.0 } else { std_dev / mean }
}

/// Correlation coefficient (Pearson)
pub fn correlation(x: &[f64], y: &[f64]) -> f64 {
    if x.len() != y.len() || x.len() < 2 {
        return 0.0;
    }
    let n = x.len() as f64;
    let sum_x: f64 = x.iter().sum();
    let sum_y: f64 = y.iter().sum();
    let sum_xy: f64 = x.iter().zip(y.iter()).map(|(a, b)| a * b).sum();
    let sum_x2: f64 = x.iter().map(|a| a * a).sum();
    let sum_y2: f64 = y.iter().map(|b| b * b).sum();

    let num = n * sum_xy - sum_x * sum_y;
    let den = ((n * sum_x2 - sum_x * sum_x) * (n * sum_y2 - sum_y * sum_y)).sqrt();

    if den == 0.0 { 0.0 } else { num / den }
}

/// Cosine similarity
pub fn cosine_similarity(a: &[f64], b: &[f64]) -> f64 {
    if a.len() != b.len() || a.is_empty() {
        return 0.0;
    }
    let dot: f64 = a.iter().zip(b.iter()).map(|(x, y)| x * y).sum();
    let norm_a: f64 = a.iter().map(|x| x * x).sum::<f64>().sqrt();
    let norm_b: f64 = b.iter().map(|x| x * x).sum::<f64>().sqrt();

    if norm_a == 0.0 || norm_b == 0.0 {
        0.0
    } else {
        dot / (norm_a * norm_b)
    }
}

/// Euclidean distance
pub fn euclidean_distance(a: &[f64], b: &[f64]) -> f64 {
    if a.len() != b.len() {
        return f64::INFINITY;
    }
    a.iter().zip(b.iter()).map(|(x, y)| (x - y).powi(2)).sum::<f64>().sqrt()
}

/// Manhattan distance
pub fn manhattan_distance(a: &[f64], b: &[f64]) -> f64 {
    if a.len() != b.len() {
        return f64::INFINITY;
    }
    a.iter().zip(b.iter()).map(|(x, y)| (x - y).abs()).sum()
}

/// Dynamic Time Warping distance (simplified)
pub fn dtw_distance(a: &[f64], b: &[f64]) -> f64 {
    let n = a.len();
    let m = b.len();
    if n == 0 || m == 0 {
        return f64::INFINITY;
    }

    let mut dtw = vec![vec![f64::INFINITY; m + 1]; n + 1];
    dtw[0][0] = 0.0;

    for i in 1..=n {
        for j in 1..=m {
            let cost = (a[i - 1] - b[j - 1]).abs();
            dtw[i][j] = cost + dtw[i - 1][j].min(dtw[i][j - 1]).min(dtw[i - 1][j - 1]);
        }
    }

    dtw[n][m]
}

/// Exponential moving average
pub fn ema(values: &[f64], alpha: f64) -> Vec<f64> {
    if values.is_empty() {
        return Vec::new();
    }
    let mut result = Vec::with_capacity(values.len());
    result.push(values[0]);
    for &v in &values[1..] {
        let prev = *result.last().unwrap();
        result.push(alpha * v + (1.0 - alpha) * prev);
    }
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_mean_std_dev() {
        let values = vec![1.0, 2.0, 3.0, 4.0, 5.0];
        let (mean, std_dev) = mean_std_dev(&values);
        assert!((mean - 3.0).abs() < 0.001);
        assert!((std_dev - 1.414).abs() < 0.01);
    }

    #[test]
    fn test_gaussian_similarity() {
        assert!((gaussian_similarity(100.0, 100.0, 10.0) - 1.0).abs() < 0.001);
        assert!(gaussian_similarity(120.0, 100.0, 10.0) < 0.2);
        assert!(gaussian_similarity(100.0, 100.0, 0.0) > 0.9);
    }

    #[test]
    fn test_correlation() {
        let x = vec![1.0, 2.0, 3.0, 4.0, 5.0];
        let y = vec![2.0, 4.0, 6.0, 8.0, 10.0];
        assert!((correlation(&x, &y) - 1.0).abs() < 0.001);
    }

    #[test]
    fn test_cosine_similarity() {
        let a = vec![1.0, 0.0, 0.0];
        let b = vec![0.0, 1.0, 0.0];
        assert!((cosine_similarity(&a, &b) - 0.0).abs() < 0.001);

        let a = vec![1.0, 2.0, 3.0];
        let b = vec![2.0, 4.0, 6.0];
        assert!((cosine_similarity(&a, &b) - 1.0).abs() < 0.001);
    }
}