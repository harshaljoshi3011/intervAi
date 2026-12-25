export const questions = [
  {
    title: 'Two Sum', level: 'Easy', fn: 'twoSum',
    text: 'Return the indexes of the two numbers that add up to target.',
    starter: 'function twoSum(nums, target) {\n  \n}',
    tests: [[[[2, 7, 11, 15], 9], [0, 1]], [[[3, 2, 4], 6], [1, 2]], [[[3, 3], 6], [0, 1]]]
  },
  {
    title: 'Valid Brackets', level: 'Easy', fn: 'isValid',
    text: 'Given a string of ()[]{}, return true if every bracket closes in the right order.',
    starter: 'function isValid(s) {\n  \n}',
    tests: [[['()[]{}'], true], [['(]'], false], [['([)]'], false], [['{[]}'], true], [['(('], false]]
  },
  {
    title: 'Longest Unique Substring', level: 'Medium', fn: 'longest',
    text: 'Return the length of the longest substring with no repeated character.',
    starter: 'function longest(s) {\n  \n}',
    tests: [[['abcabcbb'], 3], [['bbbbb'], 1], [['pwwkew'], 3], [[''], 0], [['abba'], 2]]
  },
  {
    title: 'Merge Intervals', level: 'Medium', fn: 'merge',
    text: 'Merge all overlapping intervals and return them sorted by start.',
    starter: 'function merge(intervals) {\n  \n}',
    tests: [[[[[1, 3], [2, 6], [8, 10]]], [[1, 6], [8, 10]]], [[[[4, 5], [1, 4]]], [[1, 5]]]]
  }
];
